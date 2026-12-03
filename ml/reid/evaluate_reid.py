#!/usr/bin/env python3
"""
Evaluate a trained Wildlife ReID model on Query/Gallery splits.
Reports Rank-1, Rank-5, and Mean Average Precision (mAP).
"""

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

try:
    from .dataset import WildlifeReIDDataset, build_reid_transforms, create_demo_atrw_dataset, load_reid_records, split_reid_train_query_gallery
    from .model import load_reid_checkpoint
except ImportError:
    from dataset import WildlifeReIDDataset, build_reid_transforms, create_demo_atrw_dataset, load_reid_records, split_reid_train_query_gallery
    from model import load_reid_checkpoint


def compute_reid_metrics(
    query_embeddings: np.ndarray,
    query_ids: list[str],
    gallery_embeddings: np.ndarray,
    gallery_ids: list[str],
    query_cams: list[str] | None = None,
    gallery_cams: list[str] | None = None,
) -> dict:
    """
    Compute Rank-1, Rank-5, and mAP from L2-normalized embeddings using cosine similarity.
    """
    if len(query_embeddings) == 0 or len(gallery_embeddings) == 0:
        raise ValueError("Query and gallery sets must both be non-empty.")

    q_norm = query_embeddings / np.maximum(np.linalg.norm(query_embeddings, axis=1, keepdims=True), 1e-12)
    g_norm = gallery_embeddings / np.maximum(np.linalg.norm(gallery_embeddings, axis=1, keepdims=True), 1e-12)
    sim_matrix = q_norm @ g_norm.T  # [Q, G]

    gallery_ids_arr = np.array(gallery_ids)
    gallery_cams_arr = np.array(gallery_cams) if gallery_cams else None

    aps = []
    cmc = np.zeros(len(gallery_ids), dtype=np.float64)
    valid_queries = 0

    for q_idx, q_id in enumerate(query_ids):
        sims = sim_matrix[q_idx]
        order = np.argsort(-sims)

        if query_cams and gallery_cams_arr is not None:
            q_cam = query_cams[q_idx]
            keep = ~((gallery_ids_arr[order] == q_id) & (gallery_cams_arr[order] == q_cam))
            if np.any(gallery_ids_arr[order][keep] == q_id):
                order = order[keep]

        matches = (gallery_ids_arr[order] == q_id).astype(np.int32)
        num_rel = int(matches.sum())
        if num_rel == 0:
            continue

        valid_queries += 1
        first_hit = int(np.argmax(matches))
        cmc[first_hit:] += 1.0

        # Average Precision
        rel_positions = np.where(matches == 1)[0]
        precisions = [(rank_i + 1) / (pos + 1) for rank_i, pos in enumerate(rel_positions)]
        aps.append(float(np.mean(precisions)))

    if valid_queries == 0:
        return {"numQueries": 0, "numGallery": len(gallery_ids), "rank1": 0.0, "rank5": 0.0, "mAP": 0.0}

    cmc /= valid_queries
    rank1 = float(cmc[0])
    rank5 = float(cmc[min(4, len(cmc) - 1)])
    mean_ap = float(np.mean(aps))

    return {
        "numQueries": valid_queries,
        "numGallery": len(gallery_ids),
        "rank1": round(rank1, 4),
        "rank5": round(rank5, 4),
        "mAP": round(mean_ap, 4),
    }


@torch.no_grad()
def extract_split_embeddings(model, records: list[dict], batch_size: int = 32, device: str = "cpu"):
    dataset = WildlifeReIDDataset(records, transform=build_reid_transforms(train=False))
    loader = DataLoader(dataset, batch_size=batch_size, shuffle=False, num_workers=0)
    embs = []
    ids = []
    cams = []
    for imgs, _labels, idents, cam_ids in loader:
        imgs = imgs.to(device)
        feats = model(imgs).cpu().numpy()
        embs.append(feats)
        ids.extend(list(idents))
        cams.extend(list(cam_ids))
    return np.vstack(embs), ids, cams


def evaluate_checkpoint(
    weights_path: Path,
    query_records: list[dict],
    gallery_records: list[dict],
    device: str | None = None,
    batch_size: int = 32,
) -> dict:
    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    model, checkpoint = load_reid_checkpoint(weights_path, device=device)

    q_embs, q_ids, q_cams = extract_split_embeddings(model, query_records, batch_size=batch_size, device=device)
    g_embs, g_ids, g_cams = extract_split_embeddings(model, gallery_records, batch_size=batch_size, device=device)
    metrics = compute_reid_metrics(q_embs, q_ids, g_embs, g_ids, query_cams=q_cams, gallery_cams=g_cams)
    metrics["weights"] = str(weights_path)
    metrics["embeddingDim"] = int(checkpoint.get("embedding_dim", 512))
    return metrics


def main():
    repo_root = Path(__file__).resolve().parents[2]
    default_weights = repo_root / "backend" / "ml" / "weights" / "reid_resnet50.pt"
    default_out = repo_root / "ml" / "reid" / "eval_report.json"

    parser = argparse.ArgumentParser(description="Evaluate Wildlife ReID model (Rank-1, Rank-5, mAP).")
    parser.add_argument("--data-dir", type=Path, help="Dataset directory (ATRW/folder format)")
    parser.add_argument("--manifest", type=Path, default=None, help="Optional CSV/JSON manifest")
    parser.add_argument("--weights", type=Path, default=default_weights)
    parser.add_argument("--create-demo", action="store_true", help="Evaluate on generated demo ATRW dataset")
    parser.add_argument("--report-out", type=Path, default=default_out)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    data_dir = args.data_dir
    if args.create_demo:
        data_dir = create_demo_atrw_dataset(repo_root, repo_root / "ml" / "reid" / "_demo_atrw", seed=args.seed)
    elif not data_dir:
        parser.error("Provide --data-dir or --create-demo")
        return

    records = load_reid_records(data_dir, manifest_path=args.manifest)
    _, query_records, gallery_records = split_reid_train_query_gallery(records, seed=args.seed)
    report = evaluate_checkpoint(args.weights, query_records, gallery_records)

    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
