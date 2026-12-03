"""
ResNet-50 512-dim Siamese / Triplet Embedding Network for Wildlife Re-Identification.
"""

from pathlib import Path
import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision import models


EMBEDDING_DIM = 512
REID_IMAGE_SIZE = (256, 128)  # (H, W) standard wildlife / ATRW stripe-preserving aspect


class WildlifeReIDNet(nn.Module):
    """ResNet-50 backbone with a 512-dim L2-normalized embedding projection head."""

    def __init__(self, embedding_dim: int = EMBEDDING_DIM, pretrained: bool = True, dropout: float = 0.2):
        super().__init__()
        self.embedding_dim = embedding_dim
        weights = models.ResNet50_Weights.DEFAULT if pretrained else None
        backbone = models.resnet50(weights=weights)
        in_features = backbone.fc.in_features
        backbone.fc = nn.Identity()
        self.backbone = backbone

        self.head = nn.Sequential(
            nn.Linear(in_features, embedding_dim),
            nn.BatchNorm1d(embedding_dim),
            nn.ReLU(inplace=True),
            nn.Dropout(p=dropout),
            nn.Linear(embedding_dim, embedding_dim),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        features = self.backbone(x)
        embeddings = self.head(features)
        return F.normalize(embeddings, p=2, dim=1)


def save_reid_checkpoint(
    model: WildlifeReIDNet,
    path: Path,
    metadata: dict | None = None,
) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "architecture": "resnet50_reid",
        "embedding_dim": model.embedding_dim,
        "image_size": list(REID_IMAGE_SIZE),
        "model_state_dict": model.state_dict(),
        "metadata": metadata or {},
    }
    torch.save(payload, str(path))
    return path


def load_reid_checkpoint(
    path: Path,
    device: str | torch.device = "cpu",
) -> tuple[WildlifeReIDNet, dict]:
    checkpoint = torch.load(str(path), map_location=device, weights_only=False)
    emb_dim = int(checkpoint.get("embedding_dim", EMBEDDING_DIM))
    model = WildlifeReIDNet(embedding_dim=emb_dim, pretrained=False)
    model.load_state_dict(checkpoint["model_state_dict"])
    model.to(device)
    model.eval()
    return model, checkpoint
