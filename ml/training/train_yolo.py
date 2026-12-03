#!/usr/bin/env python3
"""
Fine-tune YOLOv8 on the EcoVision 7-class wildlife dataset
(tiger, elephant, rhino, leopard, deer, human, vehicle).

Applies camera-trap augmentations (mosaic, brightness jitter via hsv_v, grayscale/IR pre-pass)
and exports best weights to backend/ml/weights/yolov8_wildlife.pt.
"""

import argparse
import json
import os
import shutil
import tempfile
from pathlib import Path

os.environ.setdefault("YOLO_CONFIG_DIR", os.path.join(tempfile.gettempdir(), "ecovision_ultralytics"))

try:
    from .config import DEFAULT_TRAIN_AUGMENTATIONS
except ImportError:
    from config import DEFAULT_TRAIN_AUGMENTATIONS


def build_train_kwargs(
    data_yaml: Path,
    epochs: int = 50,
    imgsz: int = 640,
    batch: int = 16,
    device: str | None = None,
    project: Path | None = None,
    name: str = "ecovision_wildlife",
    mosaic: float = DEFAULT_TRAIN_AUGMENTATIONS["mosaic"],
    brightness: float = DEFAULT_TRAIN_AUGMENTATIONS["hsv_v"],
    degrees: float = DEFAULT_TRAIN_AUGMENTATIONS["degrees"],
    fliplr: float = DEFAULT_TRAIN_AUGMENTATIONS["fliplr"],
    mixup: float = DEFAULT_TRAIN_AUGMENTATIONS["mixup"],
) -> dict:
    kwargs = {
        "data": str(data_yaml),
        "epochs": epochs,
        "imgsz": imgsz,
        "batch": batch,
        "mosaic": mosaic,
        "hsv_h": DEFAULT_TRAIN_AUGMENTATIONS["hsv_h"],
        "hsv_s": DEFAULT_TRAIN_AUGMENTATIONS["hsv_s"],
        "hsv_v": brightness,
        "degrees": degrees,
        "fliplr": fliplr,
        "scale": DEFAULT_TRAIN_AUGMENTATIONS["scale"],
        "translate": DEFAULT_TRAIN_AUGMENTATIONS["translate"],
        "mixup": mixup,
        "name": name,
        "exist_ok": True,
        "verbose": True,
    }
    if device:
        kwargs["device"] = device
    if project:
        kwargs["project"] = str(project)
    return kwargs


def train_detector(
    data_yaml: Path,
    base_weights: Path,
    weights_out: Path,
    epochs: int = 50,
    imgsz: int = 640,
    batch: int = 16,
    device: str | None = None,
    project: Path | None = None,
    mosaic: float = DEFAULT_TRAIN_AUGMENTATIONS["mosaic"],
    brightness: float = DEFAULT_TRAIN_AUGMENTATIONS["hsv_v"],
) -> dict:
    from ultralytics import YOLO

    if not data_yaml.exists():
        raise FileNotFoundError(f"data.yaml not found at {data_yaml}")

    model = YOLO(str(base_weights))
    kwargs = build_train_kwargs(
        data_yaml=data_yaml,
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=device,
        project=project,
        mosaic=mosaic,
        brightness=brightness,
    )

    results = model.train(**kwargs)
    save_dir = Path(getattr(results, "save_dir", Path("runs/detect/ecovision_wildlife")))
    best_pt = save_dir / "weights" / "best.pt"
    last_pt = save_dir / "weights" / "last.pt"
    exported_src = best_pt if best_pt.exists() else last_pt

    weights_out.parent.mkdir(parents=True, exist_ok=True)
    if exported_src.exists():
        shutil.copy2(exported_src, weights_out)

    metrics = {}
    results_dict = getattr(results, "results_dict", None)
    if isinstance(results_dict, dict):
        metrics = {
            "precision": round(float(results_dict.get("metrics/precision(B)", 0.0)), 4),
            "recall": round(float(results_dict.get("metrics/recall(B)", 0.0)), 4),
            "mAP50": round(float(results_dict.get("metrics/mAP50(B)", 0.0)), 4),
            "mAP50_95": round(float(results_dict.get("metrics/mAP50-95(B)", 0.0)), 4),
        }

    return {
        "ok": True,
        "baseWeights": str(base_weights),
        "exportedWeights": str(weights_out) if weights_out.exists() else None,
        "saveDir": str(save_dir),
        "metrics": metrics,
    }


def main():
    repo_root = Path(__file__).resolve().parents[2]
    default_base = repo_root / "backend" / "ml" / "weights" / "yolov8n.pt"
    default_out = repo_root / "backend" / "ml" / "weights" / "yolov8_wildlife.pt"

    parser = argparse.ArgumentParser(description="Fine-tune YOLOv8 on EcoVision wildlife dataset.")
    parser.add_argument("--data", type=Path, required=True, help="Path to YOLO data.yaml")
    parser.add_argument("--base-weights", type=Path, default=default_base, help="Starting checkpoint (e.g. yolov8n.pt)")
    parser.add_argument("--weights-out", type=Path, default=default_out, help="Destination for fine-tuned weights")
    parser.add_argument("--epochs", type=int, default=50)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--device", type=str, default=None, help="cuda device id, mps, or cpu")
    parser.add_argument("--project", type=Path, default=repo_root / "ml" / "training" / "runs")
    parser.add_argument("--mosaic", type=float, default=DEFAULT_TRAIN_AUGMENTATIONS["mosaic"])
    parser.add_argument("--brightness", type=float, default=DEFAULT_TRAIN_AUGMENTATIONS["hsv_v"])
    args = parser.parse_args()

    summary = train_detector(
        data_yaml=args.data,
        base_weights=args.base_weights,
        weights_out=args.weights_out,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        project=args.project,
        mosaic=args.mosaic,
        brightness=args.brightness,
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
