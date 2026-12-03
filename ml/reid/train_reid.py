#!/usr/bin/env python3
"""
Train a ResNet-50 512-dim Siamese / Triplet Re-Identification model on a tiger ReID
dataset (such as ATRW) and export weights to backend/ml/weights/reid_resnet50.pt.
"""

import argparse
import json
from pathlib import Path

import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader

try:
    from .dataset import (
        WildlifeReIDDataset,
        build_reid_transforms,
        create_demo_atrw_dataset,
        load_reid_records,
        split_reid_train_query_gallery,
    )
    from .evaluate_reid import evaluate_checkpoint
    from .model import EMBEDDING_DIM, WildlifeReIDNet, save_reid_checkpoint
except ImportError:
    from dataset import (
        WildlifeReIDDataset,
        build_reid_transforms,
        create_demo_atrw_dataset,
        load_reid_records,
        split_reid_train_query_gallery,
    )
    from evaluate_reid import evaluate_checkpoint
    from model import EMBEDDING_DIM, WildlifeReIDNet, save_reid_checkpoint


def batch_hard_triplet_loss(embeddings: torch.Tensor, labels: torch.Tensor, margin: float = 0.3) -> torch.Tensor:
    """
    Batch-hard triplet loss using cosine distance (1 - cos_sim) on L2-normalized embeddings.
    """
    sim = torch.matmul(embeddings, embeddings.t())
    dist = torch.clamp(1.0 - sim, min=0.0, max=2.0)

    n = labels.size(0)
    same_id = labels.unsqueeze(0) == labels.unsqueeze(1)
    eye = torch.eye(n, dtype=torch.bool, device=labels.device)
    pos_mask = same_id & ~eye
    neg_mask = ~same_id

    if not pos_mask.any() or not neg_mask.any():
        return (embeddings * 0.0).sum()

    # Hardest positive per anchor
    pos_dist = dist.clone()
    pos_dist[~pos_mask] = -1.0
    hardest_pos, _ = pos_dist.max(dim=1)

    # Hardest negative per anchor
    neg_dist = dist.clone()
    neg_dist[~neg_mask] = 1e6
    hardest_neg, _ = neg_dist.min(dim=1)

    valid = pos_mask.any(dim=1) & neg_mask.any(dim=1)
    losses = F.relu(hardest_pos[valid] - hardest_neg[valid] + margin)
    return losses.mean() if losses.numel() > 0 else (embeddings * 0.0).sum()


def siamese_cosine_loss(embeddings: torch.Tensor, labels: torch.Tensor, margin: float = 0.4) -> torch.Tensor:
    """
    Siamese pairwise cosine embedding loss across all distinct pairs in the batch.
    Pulls same-identity pairs toward cosine similarity 1.0 and pushes different-identity pairs below (1 - margin).
    """
    sim = torch.matmul(embeddings, embeddings.t())
    n = labels.size(0)
    triu = torch.triu(torch.ones(n, n, dtype=torch.bool, device=labels.device), diagonal=1)
    if not triu.any():
        return (embeddings * 0.0).sum()

    same = (labels.unsqueeze(0) == labels.unsqueeze(1))[triu]
    pair_sims = sim[triu]

    pos_loss = (1.0 - pair_sims[same]).pow(2).mean() if same.any() else 0.0
    neg_sims = pair_sims[~same]
    neg_loss = F.relu(neg_sims - (1.0 - margin)).pow(2).mean() if (~same).any() else 0.0
    return pos_loss + neg_loss


def train_reid_model(
    data_dir: Path,
    weights_out: Path,
    manifest_path: Path | None = None,
    epochs: int = 20,
    batch_size: int = 16,
    lr: float = 3e-4,
    margin: float = 0.3,
    loss_type: str = "triplet",
    pretrained: bool = True,
    device: str | None = None,
    seed: int = 42,
) -> dict:
    torch.manual_seed(seed)
    device = device or ("cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu")

    records = load_reid_records(data_dir, manifest_path=manifest_path)
    train_records, query_records, gallery_records = split_reid_train_query_gallery(records, seed=seed)

    train_ds = WildlifeReIDDataset(train_records, transform=build_reid_transforms(train=True))
    train_loader = DataLoader(train_ds, batch_size=min(batch_size, len(train_ds)), shuffle=True, drop_last=False)

    model = WildlifeReIDNet(embedding_dim=EMBEDDING_DIM, pretrained=pretrained).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    loss_fn = batch_hard_triplet_loss if loss_type == "triplet" else siamese_cosine_loss
    best_rank1 = -1.0
    history = []

    for epoch in range(1, epochs + 1):
        model.train()
        total_loss = 0.0
        steps = 0
        for imgs, labels, _idents, _cams in train_loader:
            imgs, labels = imgs.to(device), labels.to(device)
            if imgs.size(0) < 2:
                continue
            optimizer.zero_grad()
            embs = model(imgs)
            loss = loss_fn(embs, labels, margin=margin)
            if loss.requires_grad:
                loss.backward()
                optimizer.step()
            total_loss += float(loss.item())
            steps += 1
        scheduler.step()

        avg_loss = round(total_loss / max(1, steps), 4)
        history.append({"epoch": epoch, "loss": avg_loss})

        # Save latest / best checkpoint on last epoch or every 5 epochs
        if epoch == epochs or epoch % 5 == 0:
            save_reid_checkpoint(
                model,
                weights_out,
                metadata={"epoch": epoch, "lossType": loss_type, "trainLoss": avg_loss},
            )
            eval_metrics = evaluate_checkpoint(weights_out, query_records, gallery_records, device=device)
            if eval_metrics["rank1"] >= best_rank1:
                best_rank1 = eval_metrics["rank1"]
                save_reid_checkpoint(
                    model,
                    weights_out,
                    metadata={"epoch": epoch, "lossType": loss_type, "trainLoss": avg_loss, **eval_metrics},
                )

    final_metrics = evaluate_checkpoint(weights_out, query_records, gallery_records, device=device)
    return {
        "ok": True,
        "weightsOut": str(weights_out),
        "device": str(device),
        "embeddingDim": EMBEDDING_DIM,
        "lossType": loss_type,
        "numTrainImages": len(train_records),
        "history": history,
        "evalMetrics": final_metrics,
    }


def main():
    repo_root = Path(__file__).resolve().parents[2]
    default_out = repo_root / "backend" / "ml" / "weights" / "reid_resnet50.pt"

    parser = argparse.ArgumentParser(description="Train ResNet-50 512-dim Wildlife ReID network.")
    parser.add_argument("--data-dir", type=Path, help="ATRW or identity-folder dataset path")
    parser.add_argument("--manifest", type=Path, default=None, help="Optional CSV/JSON manifest")
    parser.add_argument("--weights-out", type=Path, default=default_out)
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--margin", type=float, default=0.3)
    parser.add_argument("--loss", choices=["triplet", "siamese"], default="triplet")
    parser.add_argument("--no-pretrained", action="store_true", help="Do not download ImageNet ResNet-50 weights")
    parser.add_argument("--create-demo", action="store_true", help="Generate demo ATRW dataset from sample_images/")
    parser.add_argument("--device", type=str, default=None)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    data_dir = args.data_dir
    if args.create_demo:
        data_dir = create_demo_atrw_dataset(repo_root, repo_root / "ml" / "reid" / "_demo_atrw", seed=args.seed)
    elif not data_dir:
        parser.error("Provide --data-dir or --create-demo")
        return

    summary = train_reid_model(
        data_dir=data_dir,
        weights_out=args.weights_out,
        manifest_path=args.manifest,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        margin=args.margin,
        loss_type=args.loss,
        pretrained=not args.no_pretrained,
        device=args.device,
        seed=args.seed,
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
