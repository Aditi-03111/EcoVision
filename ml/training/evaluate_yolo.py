#!/usr/bin/env python3
"""
Evaluate baseline (COCO yolov8n) vs fine-tuned wildlife YOLOv8 model on a test/val split.
Reports Precision, Recall, mAP@50, and mAP@50-95 (overall and per-class).
"""

import argparse
import json
import os
import tempfile
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np

os.environ.setdefault("YOLO_CONFIG_DIR", os.path.join(tempfile.gettempdir(), "ecovision_ultralytics"))

try:
    from .config import CLASS_TO_ID, COCO_TO_ECOVISION, WILDLIFE_CLASSES
except ImportError:
    from config import CLASS_TO_ID, COCO_TO_ECOVISION, WILDLIFE_CLASSES


IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def compute_iou_xyxy(box_a: list[float], box_b: list[float]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def compute_ap_from_pr(recalls: np.ndarray, precisions: np.ndarray) -> float:
    """Compute area under precision-recall curve using all-point interpolation."""
    mrec = np.concatenate(([0.0], recalls, [1.0]))
    mpre = np.concatenate(([1.0], precisions, [0.0]))
    for i in range(len(mpre) - 1, 0, -1):
        mpre[i - 1] = max(mpre[i - 1], mpre[i])
    idx = np.where(mrec[1:] != mrec[:-1])[0]
    return float(np.sum((mrec[idx + 1] - mrec[idx]) * mpre[idx + 1]))


def evaluate_predictions(
    ground_truths: list[dict],
    predictions: list[dict],
    class_names: list[str] | None = None,
    iou_thresholds: list[float] | None = None,
) -> dict:
    """
    Compute Precision, Recall, mAP@50, and mAP@50-95 across classes.

    ground_truths: list of { "image_id": str, "class_id": int, "bbox": [x1, y1, x2, y2] }
    predictions:   list of { "image_id": str, "class_id": int, "confidence": float, "bbox": [x1, y1, x2, y2] }
    """
    class_names = class_names or WILDLIFE_CLASSES
    iou_thresholds = iou_thresholds or [round(0.5 + 0.05 * i, 2) for i in range(10)]

    gt_by_cls_img: dict[int, dict[str, list[list[float]]]] = defaultdict(lambda: defaultdict(list))
    gt_counts: dict[int, int] = defaultdict(int)
    for gt in ground_truths:
        cid = int(gt["class_id"])
        gt_by_cls_img[cid][gt["image_id"]].append(gt["bbox"])
        gt_counts[cid] += 1

    preds_by_cls: dict[int, list[dict]] = defaultdict(list)
    for pred in predictions:
        preds_by_cls[int(pred["class_id"])].append(pred)

    per_class = {}
    ap50_list = []
    ap50_95_list = []
    prec_50_list = []
    rec_50_list = []

    for cid, cname in enumerate(class_names):
        n_gt = gt_counts.get(cid, 0)
        cls_preds = sorted(preds_by_cls.get(cid, []), key=lambda x: x["confidence"], reverse=True)

        if n_gt == 0:
            per_class[cname] = {
                "groundTruths": 0,
                "predictions": len(cls_preds),
                "precision": 0.0,
                "recall": 0.0,
                "mAP50": 0.0,
                "mAP50_95": 0.0,
            }
            continue

        aps_per_iou = []
        p_at_50 = 0.0
        r_at_50 = 0.0

        for iou_thr in iou_thresholds:
            matched: dict[str, list[bool]] = {
                img_id: [False] * len(boxes)
                for img_id, boxes in gt_by_cls_img[cid].items()
            }
            tp = np.zeros(len(cls_preds), dtype=np.float64)
            fp = np.zeros(len(cls_preds), dtype=np.float64)

            for i, pred in enumerate(cls_preds):
                img_id = pred["image_id"]
                gt_boxes = gt_by_cls_img[cid].get(img_id, [])
                best_iou = 0.0
                best_idx = -1
                for j, gt_box in enumerate(gt_boxes):
                    iou = compute_iou_xyxy(pred["bbox"], gt_box)
                    if iou > best_iou:
                        best_iou = iou
                        best_idx = j

                if best_iou >= iou_thr and best_idx >= 0 and not matched[img_id][best_idx]:
                    matched[img_id][best_idx] = True
                    tp[i] = 1.0
                else:
                    fp[i] = 1.0

            tp_cum = np.cumsum(tp)
            fp_cum = np.cumsum(fp)
            recalls = tp_cum / max(n_gt, 1)
            precisions = tp_cum / np.maximum(tp_cum + fp_cum, 1e-9)
            ap = compute_ap_from_pr(recalls, precisions)
            aps_per_iou.append(ap)

            if abs(iou_thr - 0.5) < 1e-6:
                p_at_50 = float(precisions[-1]) if len(precisions) else 0.0
                r_at_50 = float(recalls[-1]) if len(recalls) else 0.0

        ap50 = aps_per_iou[0] if aps_per_iou else 0.0
        ap50_95 = float(np.mean(aps_per_iou)) if aps_per_iou else 0.0

        per_class[cname] = {
            "groundTruths": n_gt,
            "predictions": len(cls_preds),
            "precision": round(p_at_50, 4),
            "recall": round(r_at_50, 4),
            "mAP50": round(ap50, 4),
            "mAP50_95": round(ap50_95, 4),
        }
        ap50_list.append(ap50)
        ap50_95_list.append(ap50_95)
        prec_50_list.append(p_at_50)
        rec_50_list.append(r_at_50)

    confusion = compute_confusion_matrix(ground_truths, predictions, class_names=class_names)

    return {
        "precision": round(float(np.mean(prec_50_list)) if prec_50_list else 0.0, 4),
        "recall": round(float(np.mean(rec_50_list)) if rec_50_list else 0.0, 4),
        "mAP50": round(float(np.mean(ap50_list)) if ap50_list else 0.0, 4),
        "mAP50_95": round(float(np.mean(ap50_95_list)) if ap50_95_list else 0.0, 4),
        "perClass": per_class,
        "confusionMatrix": confusion,
    }


def compute_confusion_matrix(
    ground_truths: list[dict],
    predictions: list[dict],
    class_names: list[str] | None = None,
    iou_threshold: float = 0.5,
    conf_threshold: float = 0.25,
) -> dict:
    """
    Build an (N+1) x (N+1) confusion matrix: rows = ground truth (+ background),
    columns = predicted (+ background/missed).
    """
    class_names = class_names or WILDLIFE_CLASSES
    labels = list(class_names) + ["background"]
    n = len(labels)
    bg_idx = n - 1
    matrix = [[0 for _ in range(n)] for _ in range(n)]

    gt_by_img: dict[str, list[dict]] = defaultdict(list)
    for gt in ground_truths:
        gt_by_img[gt["image_id"]].append(gt)

    preds_by_img: dict[str, list[dict]] = defaultdict(list)
    for pred in predictions:
        if pred.get("confidence", 0.0) >= conf_threshold:
            preds_by_img[pred["image_id"]].append(pred)

    all_imgs = set(gt_by_img.keys()) | set(preds_by_img.keys())
    for img_id in all_imgs:
        gts = gt_by_img.get(img_id, [])
        preds = sorted(preds_by_img.get(img_id, []), key=lambda x: x["confidence"], reverse=True)
        matched_gt = set()
        for pred in preds:
            p_cid = int(pred["class_id"])
            best_iou = 0.0
            best_j = -1
            for j, gt in enumerate(gts):
                if j in matched_gt:
                    continue
                iou = compute_iou_xyxy(pred["bbox"], gt["bbox"])
                if iou > best_iou:
                    best_iou = iou
                    best_j = j
            if best_iou >= iou_threshold and best_j >= 0:
                matched_gt.add(best_j)
                gt_cid = int(gts[best_j]["class_id"])
                matrix[gt_cid][p_cid] += 1
            else:
                matrix[bg_idx][p_cid] += 1
        for j, gt in enumerate(gts):
            if j not in matched_gt:
                gt_cid = int(gt["class_id"])
                matrix[gt_cid][bg_idx] += 1

    return {"labels": labels, "matrix": matrix}


def load_split_ground_truths(dataset_dir: Path, split: str = "test") -> tuple[list[Path], list[dict]]:
    images_dir = dataset_dir / "images" / split
    labels_dir = dataset_dir / "labels" / split
    if not images_dir.exists():
        raise FileNotFoundError(f"Split images directory not found: {images_dir}")

    image_paths = sorted(p for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    gts = []
    for img_path in image_paths:
        img = cv2.imread(str(img_path))
        if img is None:
            continue
        h, w = img.shape[:2]
        lbl_path = labels_dir / f"{img_path.stem}.txt"
        if not lbl_path.exists():
            continue
        for line in lbl_path.read_text(encoding="utf-8").splitlines():
            parts = line.strip().split()
            if len(parts) < 5:
                continue
            cid = int(float(parts[0]))
            xc, yc, bw, bh = map(float, parts[1:5])
            x1 = (xc - bw / 2.0) * w
            y1 = (yc - bh / 2.0) * h
            x2 = (xc + bw / 2.0) * w
            y2 = (yc + bh / 2.0) * h
            gts.append({
                "image_id": img_path.name,
                "class_id": cid,
                "bbox": [x1, y1, x2, y2],
            })
    return image_paths, gts


def run_model_inference(model_path: Path, image_paths: list[Path], conf: float = 0.05, map_coco: bool = False) -> list[dict]:
    from ultralytics import YOLO

    model = YOLO(str(model_path))
    names = model.names
    preds = []

    for img_path in image_paths:
        results = model(str(img_path), conf=conf, verbose=False)
        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            continue
        for box in boxes:
            raw_cid = int(box.cls[0].item())
            raw_name = str(names.get(raw_cid, f"class_{raw_cid}")).lower()
            mapped_name = COCO_TO_ECOVISION.get(raw_name, raw_name) if map_coco else raw_name
            if mapped_name not in CLASS_TO_ID:
                continue
            preds.append({
                "image_id": img_path.name,
                "class_id": CLASS_TO_ID[mapped_name],
                "confidence": float(box.conf[0].item()),
                "bbox": box.xyxy[0].tolist(),
            })
    return preds


def compare_models(
    dataset_dir: Path,
    baseline_weights: Path,
    finetuned_weights: Path | None = None,
    split: str = "test",
    conf: float = 0.05,
) -> dict:
    image_paths, gts = load_split_ground_truths(dataset_dir, split=split)

    baseline_preds = run_model_inference(baseline_weights, image_paths, conf=conf, map_coco=True)
    baseline_metrics = evaluate_predictions(gts, baseline_preds)

    report = {
        "split": split,
        "numImages": len(image_paths),
        "numGroundTruths": len(gts),
        "baseline": {
            "weights": str(baseline_weights),
            **baseline_metrics,
        },
        "finetuned": None,
    }

    if finetuned_weights and finetuned_weights.exists():
        ft_preds = run_model_inference(finetuned_weights, image_paths, conf=conf, map_coco=False)
        ft_metrics = evaluate_predictions(gts, ft_preds)
        report["finetuned"] = {
            "weights": str(finetuned_weights),
            **ft_metrics,
        }

    return report


def format_comparison_table(report: dict) -> str:
    lines = [
        f"Evaluation Split: {report['split']} ({report['numImages']} images, {report['numGroundTruths']} boxes)",
        "-" * 72,
        f"{'Model':<26} {'Precision':>10} {'Recall':>10} {'mAP@50':>10} {'mAP@50-95':>12}",
        "-" * 72,
    ]
    b = report["baseline"]
    lines.append(
        f"{'Baseline (COCO yolov8n)':<26} {b['precision']:>10.4f} {b['recall']:>10.4f} {b['mAP50']:>10.4f} {b['mAP50_95']:>12.4f}"
    )
    if report.get("finetuned"):
        f = report["finetuned"]
        lines.append(
            f"{'Fine-tuned (Wildlife)':<26} {f['precision']:>10.4f} {f['recall']:>10.4f} {f['mAP50']:>10.4f} {f['mAP50_95']:>12.4f}"
        )
    lines.append("-" * 72)
    return "\n".join(lines)


def main():
    repo_root = Path(__file__).resolve().parents[2]
    default_baseline = repo_root / "backend" / "ml" / "weights" / "yolov8n.pt"
    default_finetuned = repo_root / "backend" / "ml" / "weights" / "yolov8_wildlife.pt"
    default_out = repo_root / "ml" / "training" / "eval_report.json"

    parser = argparse.ArgumentParser(description="Evaluate baseline vs fine-tuned YOLOv8 wildlife detector.")
    parser.add_argument("--dataset-dir", type=Path, required=True, help="Prepared YOLO dataset directory")
    parser.add_argument("--split", type=str, default="test", choices=["val", "test"])
    parser.add_argument("--baseline", type=Path, default=default_baseline)
    parser.add_argument("--finetuned", type=Path, default=default_finetuned)
    parser.add_argument("--conf", type=float, default=0.05)
    parser.add_argument("--report-out", type=Path, default=default_out)
    args = parser.parse_args()

    report = compare_models(
        dataset_dir=args.dataset_dir,
        baseline_weights=args.baseline,
        finetuned_weights=args.finetuned,
        split=args.split,
        conf=args.conf,
    )
    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(format_comparison_table(report))
    print(f"Saved detailed JSON report to {args.report_out}")


if __name__ == "__main__":
    main()
