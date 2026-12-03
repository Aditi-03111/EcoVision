"""
Dataset utilities for Tiger / Wildlife Re-Identification (ATRW & folder/manifest formats).

Supports:
1. Folder-per-identity layout: `<root>/<identity_id>/*.jpg`
2. ATRW-style CSV or JSON manifest: `image_path, identity_id, [x, y, w, h], [camera_id]`
3. `--create-demo` generator using repo sample images for local smoke testing.
"""

import csv
import json
import random
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from torch.utils.data import Dataset
from torchvision import transforms

try:
    from .model import REID_IMAGE_SIZE
except ImportError:
    from model import REID_IMAGE_SIZE


IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def build_reid_transforms(train: bool = True, image_size: tuple[int, int] = REID_IMAGE_SIZE) -> transforms.Compose:
    normalize = transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    if train:
        return transforms.Compose([
            transforms.Resize(image_size),
            transforms.RandomHorizontalFlip(p=0.5),
            transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2, hue=0.05),
            transforms.RandomGrayscale(p=0.15),
            transforms.ToTensor(),
            normalize,
        ])
    return transforms.Compose([
        transforms.Resize(image_size),
        transforms.ToTensor(),
        normalize,
    ])


def load_reid_records(data_root: Path, manifest_path: Path | None = None) -> list[dict]:
    """
    Load ReID image records from either a CSV/JSON manifest or identity subfolders.
    Each record: { "image_path": Path, "identity": str, "label": int, "bbox": [x,y,w,h]|None, "camera_id": str }
    """
    records = []
    if manifest_path and manifest_path.exists():
        if manifest_path.suffix.lower() == ".csv":
            with manifest_path.open("r", encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    img_rel = row.get("image_path") or row.get("filename") or row.get("image")
                    ident = row.get("identity") or row.get("identity_id") or row.get("entity_id")
                    if not img_rel or not ident:
                        continue
                    img_p = (data_root / img_rel) if not Path(img_rel).is_absolute() else Path(img_rel)
                    bbox = None
                    if all(k in row and row[k] != "" for k in ("x", "y", "w", "h")):
                        bbox = [float(row["x"]), float(row["y"]), float(row["w"]), float(row["h"])]
                    records.append({
                        "image_path": img_p,
                        "identity": str(ident).strip(),
                        "bbox": bbox,
                        "camera_id": str(row.get("camera_id") or row.get("site") or "cam_0"),
                    })
        else:
            raw = json.loads(manifest_path.read_text(encoding="utf-8"))
            items = raw if isinstance(raw, list) else raw.get("annotations", [])
            for row in items:
                img_rel = row.get("image_path") or row.get("filename") or row.get("file_name")
                ident = row.get("identity") or row.get("identity_id") or row.get("tiger_id")
                if not img_rel or ident is None:
                    continue
                img_p = (data_root / img_rel) if not Path(img_rel).is_absolute() else Path(img_rel)
                records.append({
                    "image_path": img_p,
                    "identity": str(ident).strip(),
                    "bbox": row.get("bbox"),
                    "camera_id": str(row.get("camera_id") or row.get("site") or "cam_0"),
                })
    else:
        for sub in sorted(data_root.iterdir()):
            if not sub.is_dir():
                continue
            for img_p in sorted(sub.rglob("*")):
                if img_p.is_file() and img_p.suffix.lower() in IMAGE_EXTS:
                    records.append({
                        "image_path": img_p,
                        "identity": sub.name,
                        "bbox": None,
                        "camera_id": img_p.stem.split("_")[0] if "_" in img_p.stem else "cam_0",
                    })

    identities = sorted({r["identity"] for r in records})
    id_to_idx = {ident: i for i, ident in enumerate(identities)}
    for r in records:
        r["label"] = id_to_idx[r["identity"]]
    return records


def split_reid_train_query_gallery(
    records: list[dict],
    val_identity_ratio: float = 0.2,
    seed: int = 42,
) -> tuple[list[dict], list[dict], list[dict]]:
    """
    Split ReID records by identity (open-set evaluation):
    - Train identities: used for triplet/siamese training
    - Eval identities: split into query (1 image per identity) and gallery (remaining images)
    If fewer than 3 identities exist, splits images within identities so query & gallery stay valid.
    """
    rng = random.Random(seed)
    by_id: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        by_id[rec["identity"]].append(rec)

    valid_ids = [ident for ident, items in by_id.items() if len(items) >= 2]
    if len(valid_ids) < 2:
        raise ValueError("Need at least 2 identities with >= 2 images each for ReID training/evaluation.")

    rng.shuffle(valid_ids)
    n_eval = max(1, round(len(valid_ids) * val_identity_ratio))
    if len(valid_ids) - n_eval < 1:
        n_eval = 1

    eval_ids = set(valid_ids[:n_eval]) if len(valid_ids) >= 4 else set(valid_ids)
    train_records = []
    query_records = []
    gallery_records = []

    for ident in valid_ids:
        items = list(by_id[ident])
        rng.shuffle(items)
        if ident not in eval_ids or len(valid_ids) < 4:
            train_records.extend(items)
        if ident in eval_ids:
            query_records.append(items[0])
            gallery_records.extend(items[1:])

    # Re-index train labels contiguously
    train_ids = sorted({r["identity"] for r in train_records})
    tmap = {ident: i for i, ident in enumerate(train_ids)}
    for r in train_records:
        r["label"] = tmap[r["identity"]]

    return train_records, query_records, gallery_records


class WildlifeReIDDataset(Dataset):
    """PyTorch Dataset returning (tensor_image, integer_label, metadata_dict)."""

    def __init__(self, records: list[dict], transform: transforms.Compose | None = None):
        self.records = records
        self.transform = transform or build_reid_transforms(train=False)

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, idx: int):
        rec = self.records[idx]
        img = Image.open(rec["image_path"]).convert("RGB")
        if rec.get("bbox"):
            x, y, w, h = rec["bbox"]
            iw, ih = img.size
            x1 = max(0, int(x))
            y1 = max(0, int(y))
            x2 = min(iw, int(x + w))
            y2 = min(ih, int(y + h))
            if x2 > x1 + 4 and y2 > y1 + 4:
                img = img.crop((x1, y1, x2, y2))

        tensor = self.transform(img)
        return tensor, torch.tensor(rec["label"], dtype=torch.long), rec["identity"], rec.get("camera_id", "cam_0")


def create_demo_atrw_dataset(repo_root: Path, output_dir: Path, seed: int = 42) -> Path:
    """
    Create a small ATRW-like folder dataset from repo sample images (plus augmented viewpoints)
    for local smoke testing of ResNet-50 ReID training and evaluation.
    """
    rng = random.Random(seed)
    output_dir.mkdir(parents=True, exist_ok=True)

    candidates = []
    for folder in (repo_root / "sample_images", repo_root / "sample_videos"):
        if folder.exists():
            for p in sorted(folder.glob("*.jpg")):
                if any(k in p.name.lower() for k in ("tiger", "leopard", "elephant", "rhino")):
                    candidates.append(p)

    if len(candidates) < 4:
        # Create synthetic striped individuals if needed
        for idx in range(6):
            ident_dir = output_dir / f"TGR_{idx:03d}"
            ident_dir.mkdir(parents=True, exist_ok=True)
            base = np.full((160, 128, 3), (30 + idx * 25, 110, 180 - idx * 20), dtype=np.uint8)
            for s in range(0, 160, 18 + idx * 2):
                cv2.line(base, (0, s), (128, s + 10), (15, 15, 25), 4)
            for v in range(4):
                aug = cv2.convertScaleAbs(base, alpha=0.85 + 0.1 * v, beta=(v - 1) * 12)
                cv2.imwrite(str(ident_dir / f"cam{v}_{idx}.jpg"), aug)
        return output_dir

    for idx, src in enumerate(candidates[:6]):
        img = cv2.imread(str(src))
        if img is None:
            continue
        ident_dir = output_dir / f"IND_{idx:03d}"
        ident_dir.mkdir(parents=True, exist_ok=True)
        for v in range(4):
            alpha = 0.8 + 0.12 * v
            beta = rng.randint(-15, 15)
            aug = cv2.convertScaleAbs(img, alpha=alpha, beta=beta)
            if v == 3:
                aug = cv2.flip(aug, 1)
            cv2.imwrite(str(ident_dir / f"cam{v}_{src.stem}.jpg"), aug)

    return output_dir
