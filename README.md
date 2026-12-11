# EcoVision

**EcoVision** is a wildlife monitoring and anti-poaching prototype. Upload camera-trap media or pair a phone camera with the laptop dashboard for live video and labeled detections. The detection pipeline uses OpenCV CLAHE and YOLOv8. Individual matching uses a trained ResNet-50 checkpoint when installed, or assigns reviewable IDs and groups exact repeats of the same media. Reviewers can triage high-threat events, inspect sightings on a Leaflet map, and export reviewed data for evaluation and training.

---

## Architecture

```mermaid
flowchart TD
    Phone["Phone browser\n(Rear camera and interval scans)"]
    UI["React + Vite Dashboard\n(Events, Live Scanner, Triage, Map, Profiles, Evaluation)"]
    API["Express 5 REST API\n(backend/index.js)"]
    Prep["OpenCV CLAHE Preprocessing\n(backend/services/preprocess.js -> pipeline.py)"]
    Det["YOLOv8 Wildlife Detector\n(backend/services/detection.js -> pipeline.py)"]
    ReID["ResNet-50 512-d ReID / Fallback\n(backend/services/reid.js -> pipeline.py)"]
    Threat["Threat Classifier\n(High / Medium / Low)"]
    Store["Persistence Store\n(JSON fallback or MongoDB)"]
    Alerts["High Threat Alert Engine\n(Telegram Bot + SMTP Email + Retry + Mock Mode)"]
    Gold["Gold Dataset Exporter & Evaluation\n(YOLO Labels + ReID Crops + Confusion Matrix)"]
    TrainYOLO["ml/training/\n(Site-Stratified 80/10/10, YOLOv8 Fine-Tuning)"]
    TrainReID["ml/reid/\n(ResNet-50 Triplet/Siamese on ATRW)"]

    UI <-->|REST / JSON + Multipart Upload| API
    Phone -->|Sampled JPEG frames| API
    Phone <-->|WebRTC video and detection overlays| UI
    API -.->|SSE pairing signals and event updates| UI
    API -.->|SSE pairing signals| Phone
    API --> Prep --> Det --> ReID --> Threat --> Store
    Threat -->|High Threat| Alerts
    Store --> UI
    Store --> Gold
    Gold -->|Confirmed + Hard Negatives| TrainYOLO
    Gold -->|ReID Crops| TrainReID
    TrainYOLO -->|yolov8_wildlife.pt| Det
    TrainReID -->|reid_resnet50.pt| ReID
```

---

## Directory Structure

```text
├── backend/
│   ├── config/
│   │   ├── alerts.json & alerts.js   # Telegram/SMTP alert config & mock mode
│   │   ├── locations.js              # Reserve sector GPS registry, triage sort, time-of-day buckets
│   │   ├── models.js                 # Configurable YOLO & ReID weights + ReID threshold
│   │   └── thresholds.js             # Multi-tier detection thresholds (Species > Camera > Global)
│   ├── db/store.js                   # JSON file store (default) or MongoDB persistence
│   ├── ml/
│   │   ├── pipeline.py               # OpenCV CLAHE, YOLOv8 image/video inference, ResNet-50 embed
│   │   └── weights/                  # yolov8n.pt (baseline), yolov8_wildlife.pt, reid_resnet50.pt
│   ├── schemas/
│   │   ├── animal.js                 # Animal profile schema (confirmed / candidate / merged)
│   │   └── event.js                  # Event schema (detections, GPS, triageStatus, reviewStatus)
│   ├── services/
│   │   ├── alerting.js               # Retry-backed Telegram & Email alert dispatcher
│   │   ├── detection.js              # Node-to-Python YOLO bridge + geometry normalization
│   │   ├── evaluation.js             # Confusion matrix, per-class AP, camera FP rates
│   │   ├── goldDataset.js            # Exports confirmed/rejected events to YOLO + ReID crops
│   │   ├── liveScanner.js            # SSE event updates, WebRTC signaling, and scan cooldown
│   │   ├── preprocess.js             # Node-to-Python OpenCV CLAHE bridge
│   │   └── reid.js                   # 512-d cosine similarity ReID + candidate flow + fallback
│   ├── utils/geometry.js             # [0, 100]% bounding-box normalization & validation
│   └── index.js                      # Express API entry point
├── frontend/src/
│   ├── components/
│   │   ├── AnimalProfilesPanel.jsx   # Candidate confirmation, merge, and split UI
│   │   ├── EvaluationPanel.jsx       # Confusion matrix, AP, camera FP & Gold Dataset export
│   │   ├── EventCard.jsx             # Detection overlays, ReID badge, review & reject controls
│   │   ├── HotspotMapPanel.jsx       # Leaflet hot-spot heatmap with time-of-day filters
│   │   ├── RangerTriageQueue.jsx     # Threat + recency sorted triage queue & alert log
│   │   ├── LiveScanner.jsx           # Phone pairing, video preview, and labeled boxes
│   │   ├── Sidebar.jsx               # Workspace navigation and observation upload dialog
│   │   └── ...
│   └── App.jsx
├── ml/
│   ├── training/                     # YOLOv8 dataset prep, fine-tuning, eval & Colab notebook
│   ├── reid/                         # ResNet-50 512-d ATRW training, Rank-1/5/mAP eval & notebook
│   └── evaluation/                   # Evaluation & Gold Dataset analysis notebook
├── sample_images/ & sample_videos/   # Demo camera-trap images and video clips
├── test/                             # 64 automated unit & integration tests (node --test)
└── package.json
```

---

## Setup & Running Locally

### 1. Prerequisites
- **Node.js** `20.19+` or `22.12+` and `npm`
- **Python** `>= 3.10` with `opencv-python`, `numpy`, `ultralytics`, `torch`, `torchvision`, `pillow`

### 2. Install Dependencies

```bash
npm ci
pip install opencv-python numpy ultralytics torch torchvision pillow
```

### 3. Start the Application

Runs both the Express backend (`http://127.0.0.1:4000`) and Vite React frontend (`http://127.0.0.1:5173`):

```bash
npm run dev
```

Or run them separately:
- **Backend API:** `npm run backend` (port `4000`)
- **Frontend Client:** `npm run frontend` (port `5173`)
- **Production Build:** `npm run build`

#### Try the Live Scanner

1. Connect the phone and laptop to the same Wi-Fi. Open the laptop's **HTTPS network address**, select **Open Dashboard → Live Scanner**, then click **Start Live View**.
2. Open the full **Phone link** in your phone's browser. Check that the pairing codes match, select **Start camera**, and allow camera access. No phone app is required.
3. Allow location access on the phone. When **Phone GPS active** appears, saved detections use the phone's coordinates at scan time and update the Hot-Spot Map and other dashboard views automatically.

The scanner samples frames at intervals. A 30-second cooldown suppresses repeated labels from the same session and nearby location. When phone location is unavailable, you can enter coordinates through **Capture or upload**. Without a GPS fix or entered coordinates, live detections can be saved without a map pin. For individual uploads, select **Use current location** before analyzing the media. If the laptop says **Waiting for phone**, leave that tab open and open the link from that tab on the phone.

The phone camera needs a trusted HTTPS address. For a local demo, use [mkcert](https://github.com/FiloSottile/mkcert#mobile-devices) to create a certificate for the laptop's Wi-Fi IP. Trust the public CA certificate on your test phone and keep the private keys on the laptop. Start EcoVision with the host certificate and key:

```bash
ECOVISION_TLS_CERT=/path/to/cert.pem ECOVISION_TLS_KEY=/path/to/key.pem npm run dev
```

Use Vite's displayed **Network** address, usually `https://<laptop-wi-fi-ip>:5173`. For one-off capture over plain LAN HTTP, open **New observation → Take photo → Analyze image** in the phone's browser.

The repository includes baseline YOLOv8n weights. Its animal categories are broad. To refine a detected animal crop into a species such as tiger, leopard, or lion, install the official TorchVision EfficientNet-B2 checkpoint once:

```bash
curl -fL https://download.pytorch.org/models/efficientnet_b2_rwightman-c35c1473.pth \
  -o backend/ml/weights/efficientnet_b2_rwightman-c35c1473.pth
```

The classifier runs locally with the existing `torch` and `torchvision` dependencies. It can refine localized animal crops to labels including snow leopard, red panda, giant panda, leatherback sea turtle, and axolotl when the classifier is confident. Results depend on the detector first locating the animal. You can also add a trained `yolov8_wildlife.pt` checkpoint or set `ECOVISION_YOLO_WEIGHTS` to choose a detector.

Bundled media in `sample_images/` and `sample_videos/` displays **Verified sample** reference annotations matched by exact file content. Sample annotations have no model confidence score and are excluded from live alerts and Gold Dataset exports. Re-photographing a sample with the phone runs live inference on the new camera frame.

### Test animal IDs and movement

Upload one clear photo each of two known individuals of the same species, such as two tigers. In **Events Feed**, check the **Virtual ID** on each observation. Open **Animal Profiles** to compare the candidate profiles. If using bundled media, select **Run model on bundled samples** to run live inference instead of displaying the reference annotations. Uploading the same photo again checks same-file matching. A new view of the same individual tests learned re-identification and requires a trained checkpoint for a meaningful result. The current detector uses a single **Tiger** label across tiger subspecies.

In **Live Scanner**, **Position changed in frame** appears when a single animal of a given species has an overlapping box that shifts between recent scans. It measures apparent movement, which can include movement of the camera. Eating, sleeping, and walking require an action-recognition model trained on labeled wildlife video.

**New observation → Demo samples** includes separate **Rhino** and **Lions** photos. The greater one-horned rhinoceros photo is by BhuyanBhaskar and is available under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). [Photo source](https://commons.wikimedia.org/wiki/File:The_one-horned_rhinoceros_of_Kaziranga_National_Park.jpg)

### 4. Run Automated Tests

```bash
npm test
```

### 5. Optional Configuration (Environment Variables & Files)

| Variable / File | Purpose | Default |
| :--- | :--- | :--- |
| `MONGODB_URI`, `MONGODB_DB` | Use MongoDB instead of JSON store in `data/` | JSON files in `data/` |
| `ECOVISION_YOLO_WEIGHTS` | Override YOLOv8 weights path | Auto (`yolov8_wildlife.pt` → `yolov8n.pt`) |
| `ECOVISION_SPECIES_WEIGHTS` | Optional EfficientNet-B2 checkpoint used to refine coarse animal labels | `backend/ml/weights/efficientnet_b2_rwightman-c35c1473.pth` if installed |
| `ECOVISION_REID_WEIGHTS` | Override ResNet-50 ReID checkpoint path | `backend/ml/weights/reid_resnet50.pt` |
| `ECOVISION_REID_THRESHOLD` | Cosine similarity match threshold for trained ReID | `0.78` |
| `ECOVISION_TLS_CERT`, `ECOVISION_TLS_KEY` | Vite certificate and private key paths for trusted local HTTPS | Unset (HTTP) |
| `ECOVISION_ALERTS_MOCK` | `true` for demo mock alerts, `false` for live | `true` (via `backend/config/alerts.json`) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Live Telegram Bot credentials | Unset (mock mode) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ALERT_EMAIL_TO` | Live SMTP email alert credentials | Unset (mock mode) |

---

## ML Training & Evaluation Workflows

### Wildlife Detector Fine-Tuning (`ml/training/`)
Classes: `tiger`, `elephant`, `rhino`, `leopard`, `deer`, `human`, `vehicle`.

The demo dataset uses verified reference boxes. It uses one still per scene and includes classes from the seven-class training taxonomy. Use a fresh output directory when regenerating it to keep previous labels separate.

```bash
# 1. Prepare site-stratified 80/10/10 YOLO dataset (or use --input-dir <labeled_dir>)
python3 ml/training/prepare_dataset.py --create-demo --output-dir ml/training/datasets/wildlife_yolo

# 2. Fine-tune YOLOv8 with mosaic + brightness + IR grayscale augmentations
python3 ml/training/train_yolo.py --data ml/training/datasets/wildlife_yolo/data.yaml --epochs 50

# 3. Evaluate baseline (yolov8n.pt) vs fine-tuned (yolov8_wildlife.pt): Precision, Recall, mAP@50, mAP@50-95
python3 ml/training/evaluate_yolo.py --dataset-dir ml/training/datasets/wildlife_yolo --split test
```
Colab notebook [EcoVision_YOLOv8_Wildlife_Training.ipynb](ml/training/EcoVision_YOLOv8_Wildlife_Training.ipynb)

### Wildlife ReID Training (`ml/reid/`)
ResNet-50 backbone with 512-dim L2-normalized embeddings trained via Batch-Hard Triplet or Siamese cosine loss.

```bash
# 1. Train on ATRW-format data (or use --create-demo for smoke tests)
python3 ml/reid/train_reid.py --create-demo --loss triplet --epochs 25

# 2. Evaluate Rank-1, Rank-5, and mAP
python3 ml/reid/evaluate_reid.py --create-demo --weights backend/ml/weights/reid_resnet50.pt
```
Colab notebook [EcoVision_ReID_Training.ipynb](ml/reid/EcoVision_ReID_Training.ipynb)

### Evaluation Report Notebook (`ml/evaluation/`)
- [EcoVision_Evaluation_Report.ipynb](ml/evaluation/EcoVision_Evaluation_Report.ipynb) inspects confusion matrices, per-class AP, and false positives per camera.

---

## Dashboard Views

Select **Open Dashboard** to access the six views. **New observation** offers **Upload photo**, **Take photo**, and **Insert video**, along with demo samples and camera metadata fields.

| View | Description |
| :--- | :--- |
| **Events Feed** | Search by species, camera, or ID. Filter by threat or review status and expand **Output details** for detector, inference time, preprocessing, GPS, and re-identification data. |
| **Live Scanner** | Pair a phone, monitor connection status, and watch the video with detection boxes on the laptop. |
| **Triage Queue** | Review incidents sorted by threat and recency. Acknowledge, dispatch, or resolve incidents and inspect alert logs. Person detections show a **Possible intruder** alert on open dashboards and trigger configured Telegram or email delivery. The **People** sample previews the dashboard alert. |
| **Hot-Spot Map** | View sightings by camera location. Select a marker or camera to see its observations. Use the threat and time-of-day filters to narrow the view. A coordinate grid is available when street-map tiles cannot load. |
| **Animal Profiles** | Review candidates, confirm identities, and merge or split profiles. |
| **Evaluation** | Review per-class AP, confusion matrices, ReID metrics, and camera false positives. Export reviewed observations as the Gold Dataset. |

The project manuscript and architecture figure are available in [output/](output/).

---

## Demo the field-monitoring features

1. In **Hot-Spot Map**, open **Movement corridor** and select **TGR-DEMO · Simulated exercise**. The dashed line connects two camera sightings and the outlined vehicle sighting shows the proximity warning. Live-data corridors require repeat sightings linked to one confirmed virtual ID. A warning shows the distance to the line and the time to the nearest recorded sighting. It is a review priority based on those measurements.
2. To test **Wildlife and access overlap**, upload a wildlife capture and a separate person or vehicle capture at the same named camera up to 30 minutes apart. Nearby cameras with usable coordinates can also match within 500 m. If you use the bundled media, check **Run model on bundled samples**. Open the High Threat event in **Triage Queue → Inspect** to see both captures with their times.
3. In **Live Scanner**, pair a phone on a fixed mount. On the laptop, click **Draw zone**, mark at least three points over the live image, and click **Arm zone**. In a controlled demo, walk into the marked area or stay within it for 10 seconds. EcoVision raises a High Threat observation that can be reviewed. The zone is scoped to the live camera session and needs recalibration if the camera moves.
4. Open **Compare raw and CLAHE** on a processed photo or video keyframe and move the slider. A dark capture makes the difference easiest to see.

## API Reference

Base URL: `http://localhost:4000`

### Health & Summary
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, `schemaVersion` (`1.0.0`), and active `storeType` (`json` or `mongodb`). |
| `GET` | `/api/summary` | Aggregate counts: `total`, `highThreat`, `mediumThreat`, `pending`, `knownAnimals`. |

### Events & Media Ingestion
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/events` | List events sorted newest-first. Optional query filters: `?status=pending\|reviewed\|confirmed\|rejected`, `?threat=low\|medium\|high`. |
| `GET` | `/api/events/stream` | SSE stream. New saved observations emit an `event-change` message containing the event ID and, for person detections, the dashboard alert details. |
| `GET` | `/api/events/:id` | Retrieve a single event by ID. |
| `POST` | `/api/upload` | `multipart/form-data` (`image` file up to 100 MB, optional `location`, `timestamp`, `cameraType`, `threshold`, `lat`, `lng`). Runs CLAHE → YOLOv8 → ReID → threat classification → auto High Threat alerts. |
| `PATCH` | `/api/events/:id/review` | Update review status (`{ reviewStatus: "pending" \| "reviewed" \| "confirmed" \| "rejected" }`). |
| `DELETE` | `/api/events/:id` | Delete an event by ID. |

### Live Scanner

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/scanner/:room/signals?role=camera\|viewer` | Subscribe to WebRTC pairing signals. Each room allows one camera and one viewer. |
| `POST` | `/api/scanner/:room/signals` | Relay a `ready`, `watch`, `offer`, or `answer` message. Offers and answers include SDP. |
| `POST` | `/api/scanner/:room/frame` | Scan a JPEG up to 1 MB using multipart field `image`. Returns detections and the saved event ID, or a null ID when no event was saved. |

### Ranger Triage & Alerting
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/triage` | Events sorted by threat level (`high` > `medium` > `low`), triage state, and recency. Filters: `?threat=...`, `?triageStatus=...`, `?timeOfDay=dawn\|day\|dusk\|night`. |
| `PATCH` | `/api/events/:id/triage` | Update incident triage state (`{ triageStatus: "open" \| "acknowledged" \| "dispatched" \| "resolved", note? }`). |
| `GET` | `/api/config/alerts` | Inspect sanitized Telegram/Email alerting config and `mockMode`. |
| `PATCH` | `/api/config/alerts` | Update alerting settings (`mockMode`, `retry`, `telegram`, `email`) at runtime. |
| `POST` | `/api/config/alerts/reset` | Reset runtime alerting overrides back to `backend/config/alerts.json` / env defaults. |
| `GET` | `/api/alerts/log` | Recent alert dispatch history (`?limit=30`). |
| `POST` | `/api/alerts/test` | Trigger a High Threat test alert (pass optional `{ eventId }` or `{ location, lat, lng }`). |

### Animal Re-Identification Profiles
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/animals` | List animal profiles. Query filters: `?status=confirmed\|candidate\|merged`, `?species=...`, `?includeMerged=true`. |
| `GET` | `/api/animals/:identity` | Fetch profile details and linked detection events. |
| `PATCH` | `/api/animals/:identity` | Confirm a candidate profile (`{ profileStatus: "confirmed" }`) or update `species` / `notes`. |
| `POST` | `/api/animals/merge` | Merge duplicate/candidate profiles (`{ sourceIdentity \| sourceIdentities, targetIdentity, force? }`), averaging embeddings and reassigning events. |
| `POST` | `/api/animals/split` | Split misgrouped events into a new profile (`{ sourceIdentity, eventIds, newIdentity?, species?, notes? }`). |

### Thresholds & Model Weights Configuration
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/config/thresholds` | Active global, camera-type, and species detection confidence thresholds. |
| `PATCH` | `/api/config/thresholds` | Update thresholds dynamically (values in `[0.05, 0.95]`). |
| `POST` | `/api/config/thresholds/reset` | Reset thresholds to defaults. |
| `GET` | `/api/config/model` | Inspect active YOLO & ReID weights paths, availability, and `reidMatchThreshold`. |
| `PATCH` | `/api/config/model` | Switch active `yoloWeightsPath`, `reidWeightsPath`, or `reidMatchThreshold` (`[0.10, 0.99]`). |
| `POST` | `/api/config/model/reset` | Reset runtime model overrides. |

### Evaluation & Gold Dataset Export
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/evaluation` | Returns detector baseline-vs-trained comparison, ReID metrics, confusion matrix, per-class AP, and false positives per camera. |
| `POST` | `/api/export/gold-dataset` | Exports `confirmed` and `rejected` events to `exports/gold_dataset/` (YOLO `.txt` labels, hard-negative empties, `yolo/data.yaml`, and OpenCV ReID crops). |
| `GET` | `/api/export/gold-dataset` | Returns the latest `gold_manifest.json` or current eligible `confirmed`/`rejected` counts. |
