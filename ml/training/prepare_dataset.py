#!/usr/bin/env python3
"""
Prepare a YOLO-format wildlife dataset with site-stratified 80/10/10 splitting
and camera-trap augmentations (brightness jitter, grayscale/IR simulation, mosaic-ready labels).

Supports:
1. Directory input containing `images/` and `labels/` (with optional `metadata.csv` or `metadata.json`
   mapping filenames to `site` / `camera_site` / `location`).
2. Manifest CSV/JSON input with `image_path`, `label_path` (or `annotations`), and `site`.
3. `--create-demo` mode to build a small valid dataset from local `sample_images/` for smoke testing.
"""

import argparse
import csv
import json
import os
import random
import shutil
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np

try:
    from .config import CLASS_TO_ID, DEFAULT_SPLIT_RATIOS, WILDLIFE_CLASSES
except ImportError:
    from config import CLASS_TO_ID, DEFAULT_SPLIT_RATIOS, WILDLIFE_CLASSES


IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def infer_site_from_path(image_path: Path, explicit_sites: dict[str, str] | None = None) -> str:
    """Resolve camera site identifier from metadata map, parent folder, or filename prefix."""
    if explicit_sites:
        for key in (str(image_path), image_path.name, image_path.stem):
            if key in explicit_sites and explicit_sites[key]:
                return str(explicit_sites[key]).strip()

    parent_name = image_path.parent.name.lower()
    if parent_name not in {"images", "train", "val", "test", "raw", "sample_images", ""}:
        return image_path.parent.name

    stem = image_path.stem
    if "__" in stem:
        return stem.split("__", 1)[0]
    if "_" in stem:
        prefix = stem.split("_", 1)[0]
        if prefix.lower().startswith("site") or prefix.lower().startswith("cam"):
            return prefix
    return f"site_{stem[:8]}"


def read_yolo_labels(label_path: Path) -> list[tuple[int, float, float, float, float]]:
    """Read YOLO format annotations: class_id xc yc w h (normalized 0..1)."""
    if not label_path or not label_path.exists():
        return []
    boxes = []
    for line in label_path.read_text(encoding="utf-8").splitlines():
        parts = line.strip().split()
        if len(parts) < 5:
            continue
        cls_id = int(float(parts[0]))
        xc, yc, w, h = map(float, parts[1:5])
        if 0 <= cls_id < len(WILDLIFE_CLASSES) and w > 0 and h > 0:
            boxes.append((
                cls_id,
                float(np.clip(xc, 0.0, 1.0)),
                float(np.clip(yc, 0.0, 1.0)),
                float(np.clip(w, 0.001, 1.0)),
                float(np.clip(h, 0.001, 1.0)),
            ))
    return boxes


def write_yolo_labels(label_path: Path, boxes: list[tuple[int, float, float, float, float]]) -> None:
    label_path.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"{cls_id} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}" for cls_id, xc, yc, w, h in boxes]
    label_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")


def site_stratified_split(
    records: list[dict],
    ratios: dict[str, float] | None = None,
    seed: int = 42,
) -> dict[str, list[dict]]:
    """
    Split records into train/val/test (~80/10/10) grouped by `site` so all images
    from the same camera trap stay in the same split, while stratifying dominant classes.
    """
    ratios = ratios or DEFAULT_SPLIT_RATIOS
    rng = random.Random(seed)

    if not records:
        return {"train": [], "val": [], "test": []}

    site_groups: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        site_groups[rec["site"]].append(rec)

    sites = list(site_groups.keys())

    # If fewer than 3 distinct sites exist, fall back to class-stratified item split
    # so val and test are non-empty when possible.
    if len(sites) < 3 and len(records) >= 5:
        by_class: dict[int, list[dict]] = defaultdict(list)
        for rec in records:
            dom_cls = rec["classes"][0] if rec["classes"] else -1
            by_class[dom_cls].append(rec)
        splits = {"train": [], "val": [], "test": []}
        for cls_items in by_class.values():
            rng.shuffle(cls_items)
            n = len(cls_items)
            n_val = max(1, round(n * ratios["val"])) if n >= 3 else 0
            n_test = max(1, round(n * ratios["test"])) if n >= 4 else 0
            n_train = max(1, n - n_val - n_test)
            splits["train"].extend(cls_items[:n_train])
            splits["val"].extend(cls_items[n_train:n_train + n_val])
            splits["test"].extend(cls_items[n_train + n_val:])
        return splits

    # Compute each site's dominant class and count for stratified greedy assignment
    site_meta = []
    for site in sites:
        items = site_groups[site]
        cls_counts = Counter(c for item in items for c in item["classes"])
        dom_cls = cls_counts.most_common(1)[0][0] if cls_counts else -1
        site_meta.append((site, dom_cls, len(items), cls_counts))

    rng.shuffle(site_meta)
    # Sort largest sites first within shuffled order for balanced bin packing
    site_meta.sort(key=lambda x: x[2], reverse=True)

    total_items = len(records)
    targets = {
        split: max(1, round(total_items * r)) if total_items >= 3 else 0
        for split, r in ratios.items()
    }
    split_counts = {"train": 0, "val": 0, "test": 0}
    split_class_counts: dict[str, Counter] = {s: Counter() for s in ratios}
    splits: dict[str, list[dict]] = {"train": [], "val": [], "test": []}

    split_order = ["train", "val", "test"]
    for site, dom_cls, count, cls_counts in site_meta:
        # Ensure empty val/test/train get filled first when sites >= 3
        empty_splits = [s for s in ("val", "test", "train") if len(splits[s]) == 0]
        if empty_splits and len(site_meta) >= 3:
            # Prefer assigning smaller sites to val/test if still empty
            chosen = empty_splits[0] if count <= max(2, total_items // 4) or "train" not in empty_splits else "train"
        else:
            # Choose split with largest relative deficit and lowest saturation of dom_cls
            def score(s: str) -> tuple[float, float]:
                target = max(targets[s], 1)
                fill_ratio = split_counts[s] / target
                cls_ratio = split_class_counts[s][dom_cls] / max(1, target)
                return (fill_ratio + 0.25 * cls_ratio, split_order.index(s))

            chosen = min(split_order, key=score)

        splits[chosen].extend(site_groups[site])
        split_counts[chosen] += count
        split_class_counts[chosen].update(cls_counts)

    return splits


def augment_brightness_and_grayscale(
    img: np.ndarray,
    boxes: list[tuple[int, float, float, float, float]],
    brightness_range: tuple[float, float] = (0.65, 1.35),
    grayscale_prob: float = 0.25,
    rng: random.Random | None = None,
) -> tuple[np.ndarray, list[tuple[int, float, float, float, float]], str]:
    """
    Apply camera-trap relevant brightness scaling and optional IR grayscale conversion.
    Returns (augmented_bgr_image, boxes, augmentation_tag).
    """
    rng = rng or random.Random()
    alpha = rng.uniform(*brightness_range)
    beta = rng.uniform(-18, 18)
    aug = cv2.convertScaleAbs(img, alpha=alpha, beta=beta)
    tag = f"bright_{alpha:.2f}"

    if rng.random() < grayscale_prob:
        gray = cv2.cvtColor(aug, cv2.COLOR_BGR2GRAY)
        aug = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
        tag += "_gray"

    return aug, list(boxes), tag


def create_mosaic_sample(
    samples: list[tuple[np.ndarray, list[tuple[int, float, float, float, float]]]],
    img_size: int = 640,
    rng: random.Random | None = None,
) -> tuple[np.ndarray, list[tuple[int, float, float, float, float]]]:
    """
    Create a 2x2 mosaic image and transformed YOLO bounding boxes from 4 samples.
    """
    rng = rng or random.Random()
    if len(samples) < 4:
        raise ValueError("Mosaic requires at least 4 samples.")

    cx = rng.randint(int(img_size * 0.3), int(img_size * 0.7))
    cy = rng.randint(int(img_size * 0.3), int(img_size * 0.7))
    canvas = np.full((img_size, img_size, 3), 114, dtype=np.uint8)
    out_boxes: list[tuple[int, float, float, float, float]] = []

    quads = [
        (0, 0, cx, cy),
        (cx, 0, img_size, cy),
        (0, cy, cx, img_size),
        (cx, cy, img_size, img_size),
    ]

    for (img, boxes), (qx1, qy1, qx2, qy2) in zip(samples[:4], quads):
        qw, qh = qx2 - qx1, qy2 - qy1
        if qw <= 0 or qh <= 0:
            continue
        resized = cv2.resize(img, (qw, qh))
        canvas[qy1:qy2, qx1:qx2] = resized

        for cls_id, xc, yc, w, h in boxes:
            px1 = qx1 + (xc - w / 2.0) * qw
            py1 = qy1 + (yc - h / 2.0) * qh
            px2 = qx1 + (xc + w / 2.0) * qw
            py2 = qy1 + (yc + h / 2.0) * qh

            px1 = float(np.clip(px1, 0, img_size))
            py1 = float(np.clip(py1, 0, img_size))
            px2 = float(np.clip(px2, 0, img_size))
            py2 = float(np.clip(py2, 0, img_size))

            nw = (px2 - px1) / img_size
            nh = (py2 - py1) / img_size
            if nw > 0.01 and nh > 0.01:
                nxc = ((px1 + px2) / 2.0) / img_size
                nyc = ((py1 + py2) / 2.0) / img_size
                out_boxes.append((cls_id, nxc, nyc, nw, nh))

    return canvas, out_boxes


def load_explicit_sites(input_dir: Path) -> dict[str, str]:
    sites: dict[str, str] = {}
    csv_path = input_dir / "metadata.csv"
    json_path = input_dir / "metadata.json"

    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                fname = row.get("filename") or row.get("image") or row.get("image_path")
                site = row.get("site") or row.get("camera_site") or row.get("location")
                if fname and site:
                    sites[fname] = site

    if json_path.exists():
        data = json.loads(json_path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            for k, v in data.items():
                sites[k] = v.get("site", v) if isinstance(v, dict) else str(v)
        elif isinstance(data, list):
            for row in data:
                fname = row.get("filename") or row.get("image")
                site = row.get("site") or row.get("camera_site") or row.get("location")
                if fname and site:
                    sites[fname] = site
    return sites


def collect_records(input_dir: Path) -> list[dict]:
    explicit_sites = load_explicit_sites(input_dir)
    images_root = input_dir / "images" if (input_dir / "images").exists() else input_dir
    labels_root = input_dir / "labels" if (input_dir / "labels").exists() else input_dir

    records = []
    for img_path in sorted(images_root.rglob("*")):
        if not img_path.is_file() or img_path.suffix.lower() not in IMAGE_EXTS:
            continue
        rel = img_path.relative_to(images_root)
        cand_label = labels_root / rel.with_suffix(".txt")
        if not cand_label.exists():
            cand_label = img_path.with_suffix(".txt")

        boxes = read_yolo_labels(cand_label)
        site = infer_site_from_path(img_path, explicit_sites)
        records.append({
            "image_path": img_path,
            "label_path": cand_label if cand_label.exists() else None,
            "boxes": boxes,
            "classes": [b[0] for b in boxes],
            "site": site,
        })
    return records


def build_demo_dataset(repo_root: Path, output_dir: Path, seed: int = 42) -> Path:
    """
    Build a small synthetic/sample YOLO dataset from `sample_images/` & `sample_videos/*.jpg`
    plus synthetic multi-site variations so training & evaluation scripts can be verified locally.
    """
    raw_dir = output_dir / "_demo_raw"
    (raw_dir / "images").mkdir(parents=True, exist_ok=True)
    (raw_dir / "labels").mkdir(parents=True, exist_ok=True)

    sample_sources = []
    for folder in (repo_root / "sample_images", repo_root / "sample_videos"):
        if folder.exists():
            for p in sorted(folder.glob("*.jpg")):
                sample_sources.append(p)

    keyword_to_class = [
        ("tiger", "tiger"),
        ("elephant", "elephant"),
        ("rhino", "rhino"),
        ("leopard", "leopard"),
        ("deer", "deer"),
        ("zebra", "deer"),
        ("bear", "tiger"),
        ("human", "human"),
        ("intruder", "human"),
        ("vehicle", "vehicle"),
        ("patrol", "vehicle"),
    ]

    metadata = {}
    site_names = ["site_north_ridge", "site_east_gate", "site_waterhole_04", "site_south_sector", "site_perimeter_05"]

    idx = 0
    for src in sample_sources:
        lower = src.name.lower()
        matched_classes = [cls_name for kw, cls_name in keyword_to_class if kw in lower]
        if not matched_classes:
            matched_classes = ["deer"]

        # Create 2 site variations per source image so site-stratified 80/10/10 has >= 5 sites
        for copy_i in range(2):
            site = site_names[(idx + copy_i) % len(site_names)]
            out_name = f"{site}__{src.stem}_{copy_i}.jpg"
            dst_img = raw_dir / "images" / out_name
            dst_lbl = raw_dir / "labels" / f"{Path(out_name).stem}.txt"

            img = cv2.imread(str(src))
            if img is None:
                continue
            if copy_i == 1:
                img = cv2.convertScaleAbs(img, alpha=0.82, beta=-10)
            cv2.imwrite(str(dst_img), img)

            boxes = []
            for b_i, cls_name in enumerate(matched_classes[:2]):
                cls_id = CLASS_TO_ID[cls_name]
                xc = 0.35 + 0.25 * b_i
                yc = 0.50
                boxes.append((cls_id, xc, yc, 0.38, 0.45))
            write_yolo_labels(dst_lbl, boxes)
            metadata[out_name] = {"site": site}
            idx += 1

    # Fallback if sample folders were empty
    if idx == 0:
        for i in range(10):
            site = site_names[i % len(site_names)]
            out_name = f"{site}__synthetic_{i}.jpg"
            img = np.full((320, 320, 3), 60 + (i * 15) % 120, dtype=np.uint8)
            cv2.rectangle(img, (80, 80), (220, 220), (30, 180, 240), -1)
            cv2.imwrite(str(raw_dir / "images" / out_name), img)
            cls_id = i % len(WILDLIFE_CLASSES)
            write_yolo_labels(raw_dir / "labels" / f"{Path(out_name).stem}.txt", [(cls_id, 0.47, 0.47, 0.44, 0.44)])
            metadata[out_name] = {"site": site}

    (raw_dir / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return prepare_dataset(raw_dir, output_dir, augment_train=True, seed=seed)


def prepare_dataset(
    input_dir: Path,
    output_dir: Path,
    augment_train: bool = True,
    grayscale_prob: float = 0.25,
    mosaic_count: int = 0,
    seed: int = 42,
) -> Path:
    records = collect_records(input_dir)
    if not records:
        raise ValueError(f"No images found in {input_dir}")

    splits = site_stratified_split(records, DEFAULT_SPLIT_RATIOS, seed=seed)
    rng = random.Random(seed)

    for split_name in ("train", "val", "test"):
        (output_dir / "images" / split_name).mkdir(parents=True, exist_ok=True)
        (output_dir / "labels" / split_name).mkdir(parents=True, exist_ok=True)

    summary = {"splits": {}, "sites": {}, "classes": Counter()}
    train_samples_for_mosaic = []

    for split_name, items in splits.items():
        summary["splits"][split_name] = len(items)
        summary["sites"][split_name] = sorted({item["site"] for item in items})

        for item in items:
            src_img = item["image_path"]
            stem = f"{item['site']}__{src_img.stem}"
            dst_img = output_dir / "images" / split_name / f"{stem}{src_img.suffix.lower()}"
            dst_lbl = output_dir / "labels" / split_name / f"{stem}.txt"

            shutil.copy2(src_img, dst_img)
            write_yolo_labels(dst_lbl, item["boxes"])
            for c in item["classes"]:
                summary["classes"][WILDLIFE_CLASSES[c]] += 1

            if split_name == "train" and augment_train:
                img = cv2.imread(str(src_img))
                if img is not None:
                    train_samples_for_mosaic.append((img, item["boxes"]))
                    aug_img, aug_boxes, tag = augment_brightness_and_grayscale(
                        img,
                        item["boxes"],
                        grayscale_prob=grayscale_prob,
                        rng=rng,
                    )
                    aug_stem = f"{stem}__aug_{tag}"
                    cv2.imwrite(str(output_dir / "images" / "train" / f"{aug_stem}.jpg"), aug_img)
                    write_yolo_labels(output_dir / "labels" / "train" / f"{aug_stem}.txt", aug_boxes)

    # Optional offline mosaic samples on train split
    if augment_train and mosaic_count > 0 and len(train_samples_for_mosaic) >= 4:
        for m_idx in range(mosaic_count):
            chosen = rng.sample(train_samples_for_mosaic, 4)
            m_img, m_boxes = create_mosaic_sample(chosen, img_size=640, rng=rng)
            m_stem = f"mosaic_{m_idx:03d}"
            cv2.imwrite(str(output_dir / "images" / "train" / f"{m_stem}.jpg"), m_img)
            write_yolo_labels(output_dir / "labels" / "train" / f"{m_stem}.txt", m_boxes)

    data_yaml = output_dir / "data.yaml"
    names_block = "\n".join(f"  {idx}: {name}" for idx, name in enumerate(WILDLIFE_CLASSES))
    yaml_content = (
        f"path: {output_dir.resolve()}\n"
        f"train: images/train\n"
        f"val: images/val\n"
        f"test: images/test\n\n"
        f"nc: {len(WILDLIFE_CLASSES)}\n"
        f"names:\n{names_block}\n"
    )
    data_yaml.write_text(yaml_content, encoding="utf-8")

    summary["classes"] = dict(summary["classes"])
    (output_dir / "split_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return data_yaml


def main():
    parser = argparse.ArgumentParser(description="Prepare site-stratified 80/10/10 YOLO wildlife dataset.")
    parser.add_argument("--input-dir", type=Path, help="Directory with images/ and labels/ (and optional metadata.csv/json)")
    parser.add_argument("--output-dir", type=Path, required=True, help="Output YOLO dataset directory")
    parser.add_argument("--create-demo", action="store_true", help="Build demo dataset from repo sample_images/")
    parser.add_argument("--no-augment", action="store_true", help="Disable offline brightness/grayscale train augmentation")
    parser.add_argument("--grayscale-prob", type=float, default=0.25, help="Probability of IR grayscale augmentation")
    parser.add_argument("--mosaic-count", type=int, default=0, help="Number of extra offline 2x2 mosaic images for train")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[2]
    if args.create_demo:
        yaml_path = build_demo_dataset(repo_root, args.output_dir, seed=args.seed)
    elif args.input_dir:
        yaml_path = prepare_dataset(
            args.input_dir,
            args.output_dir,
            augment_train=not args.no_augment,
            grayscale_prob=args.grayscale_prob,
            mosaic_count=args.mosaic_count,
            seed=args.seed,
        )
    else:
        parser.error("Provide either --input-dir or --create-demo")
        return

    print(json.dumps({"ok": True, "data_yaml": str(yaml_path)}))


if __name__ == "__main__":
    main()
