from pathlib import Path
from docx import Document
from docx.shared import Cm, Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output"
DOCX_OUT = OUT / "EcoVision_Revised_SmartCom_Manuscript.docx"


def font(size, bold=False):
    candidates = [
        "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
        "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def add_architecture_figure(path):
    width, height = 1800, 620
    im = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(im)
    title_font = font(38, True)
    text_font = font(27)
    small_font = font(23)
    draw.text((60, 42), "EcoVision prototype data flow and decision boundaries", fill="#15261a", font=title_font)
    boxes = [
        (55, 180, 315, 405, "Camera trap\nimage or video", "Capture"),
        (390, 180, 650, 405, "OpenCV CLAHE\ncontrast enhancement", "Preprocess"),
        (725, 180, 985, 405, "YOLOv8\nanimal / human /\nvehicle detection", "Detect"),
        (1060, 180, 1320, 405, "ReID embedding +\nopen-set candidate\nreview", "Identify"),
        (1395, 180, 1745, 405, "Structured event\ntriage, human-intrusion\nalert, feedback export", "Review / alert"),
    ]
    colors = ["#dfeee3", "#dcecf7", "#f9ead4", "#eadff4", "#f9dfdf"]
    for idx, (x1, y1, x2, y2, body, heading) in enumerate(boxes):
        draw.rounded_rectangle((x1, y1, x2, y2), radius=16, fill=colors[idx], outline="#32483a", width=3)
        draw.text((x1 + 22, y1 + 22), heading, fill="#15261a", font=font(28, True))
        y = y1 + 83
        for line in body.split("\n"):
            draw.text((x1 + 22, y), line, fill="#243529", font=text_font)
            y += 34
        if idx < len(boxes) - 1:
            ax = x2 + 18
            ay = (y1 + y2) // 2
            draw.line((ax, ay, ax + 42, ay), fill="#314b38", width=6)
            draw.polygon([(ax + 42, ay), (ax + 25, ay - 11), (ax + 25, ay + 11)], fill="#314b38")
    draw.text((60, 500), "Solid flow: implemented orchestration. Dashed validation boundary: fine-tuned weights, field latency,\nopen-set calibration, and live alert delivery require reported experiments before operational claims.", fill="#4b4b4b", font=small_font)
    im.save(path)


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def set_cell_text(cell, text, bold=False, size=8.5):
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(text)
    r.bold = bold
    r.font.name = "Times New Roman"
    r._element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    r.font.size = Pt(size)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP


def add_table(doc, headers, rows, widths=None):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"
    for idx, header in enumerate(headers):
        cell = table.rows[0].cells[idx]
        set_cell_text(cell, header, bold=True)
        set_cell_shading(cell, "DDEBDD")
    for row in rows:
        cells = table.add_row().cells
        for idx, value in enumerate(row):
            set_cell_text(cells[idx], value)
    if widths:
        for row in table.rows:
            for idx, width in enumerate(widths):
                row.cells[idx].width = Cm(width)
    doc.add_paragraph()
    return table


def add_caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(6)
    r = p.add_run(text)
    r.italic = True
    r.font.name = "Times New Roman"
    r.font.size = Pt(9)


def add_heading(doc, text, level=1):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8 if level == 1 else 5)
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run(text)
    r.bold = True
    r.font.name = "Times New Roman"
    r.font.size = Pt(12 if level == 1 else 10.5)
    return p


def add_body(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.first_line_indent = Cm(0.35)
    r = p.add_run(text)
    r.font.name = "Times New Roman"
    r.font.size = Pt(12)
    return p


def add_bullet(doc, text):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.space_after = Pt(1)
    r = p.add_run(text)
    r.font.name = "Times New Roman"
    r.font.size = Pt(11)
    return p


def main():
    OUT.mkdir(exist_ok=True)
    figure_path = OUT / "ecovision_architecture.png"
    add_architecture_figure(figure_path)
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.2)
    section.left_margin = Cm(2.35)
    section.right_margin = Cm(2.35)

    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Times New Roman"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    normal.font.size = Pt(10)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(8)
    r = p.add_run("EcoVision: A Prototype for Non-Invasive Animal Re-Identification\nand Human-Intrusion Alerting in Camera-Trap Workflows")
    r.bold = True
    r.font.name = "Times New Roman"
    r.font.size = Pt(16)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run("Aditi Sahoo, Keerthi G, Rishika V, and Ashwini Kallesh")
    r.font.name = "Times New Roman"
    r.font.size = Pt(10.5)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(12)
    r = p.add_run("Department of Artificial Intelligence and Machine Learning,\nBMS Institute of Technology and Management, Bengaluru, Karnataka, India\nCorresponding author: 24ug1byai349@bmsit.in\nFaculty advisor: Prof. Megha S, Assistant Professor, Department of Artificial Intelligence and Machine Learning,\nBMS Institute of Technology and Management, Bengaluru, India; s.megha@bmsit.in")
    r.font.name = "Times New Roman"
    r.font.size = Pt(9.5)

    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(1.0)
    p.paragraph_format.right_indent = Cm(1.0)
    p.paragraph_format.space_after = Pt(5)
    lead = p.add_run("Abstract. ")
    lead.bold = True
    lead.font.name = "Times New Roman"
    body = p.add_run(
        "Camera-trap programmes need both reliable individual-animal records and timely review of human activity, yet these workflows are often separated. "
        "EcoVision is a full-stack prototype that links image or video ingestion, OpenCV contrast enhancement, YOLOv8-based object detection, candidate-based animal re-identification, reviewer reconciliation, and rule-based human-intrusion triage. "
        "This paper documents the implementation boundary of the current repository and distinguishes executable components from unvalidated operational claims. The prototype stores traceable event metadata, supports configurable detection thresholds, exposes candidate merge and split workflows, and exports reviewer-confirmed examples for later model improvement. "
        "The checked-in system includes a baseline YOLOv8 weight file and a train/evaluate workflow for wildlife detection; its fine-tuned detector checkpoint and ResNet-50 ReID checkpoint are not bundled, so the present artifact does not claim field accuracy, real-time edge latency, or validated open-set performance. "
        "The contribution is therefore an auditable prototype and evaluation protocol for future camera- and identity-disjoint experiments, not an autonomous poaching classifier."
    )
    body.font.name = "Times New Roman"
    body.font.size = Pt(9.5)
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(1.0)
    p.paragraph_format.right_indent = Cm(1.0)
    p.paragraph_format.space_after = Pt(10)
    lead = p.add_run("Keywords: ")
    lead.bold = True
    lead.font.name = "Times New Roman"
    r = p.add_run("camera traps, animal re-identification, human-intrusion alerting, edge AI, YOLOv8, CLAHE")
    r.font.name = "Times New Roman"
    r.font.size = Pt(9.5)

    add_heading(doc, "1 Introduction")
    add_body(doc, "Camera traps provide a non-invasive way to observe wildlife, but they create a practical gap between collecting an image and taking a field decision. Individual animal re-identification (ReID) requires stable identity evidence across viewpoints, camera sites, and changing illumination. In parallel, protected-area teams may need an auditable queue when people or vehicles appear close to wildlife. These requirements overlap in deployment but are not equivalent tasks: species classification assigns a taxon, detection localises an object, ReID compares an individual to an identity gallery, and a human-intrusion alert is a rule-based operational signal rather than proof of illegal activity [1, 13, 14].")
    add_body(doc, "The prior EcoVision manuscript was framed as a broad survey. This revision instead documents the current prototype in the linked repository and states its evidence boundary. Its practical contribution is an integrated, reviewable workflow: media enters a versioned event record; contrast enhancement and detection create traceable metadata; an animal crop either matches a compatible profile or becomes a candidate; reviewers can confirm, merge, or split profiles; and high-threat rules can create mock or configured alert messages. No claim is made that detecting a person establishes poaching intent.")
    add_body(doc, "The paper makes four contributions: (1) it defines a task-separated camera-trap workflow; (2) it documents the prototype's implemented services, configuration points, and reviewer controls; (3) it specifies an evaluation design that avoids identity, camera, and location leakage; and (4) it names the missing model, hardware, and field evidence required before deployment claims are appropriate.")

    add_heading(doc, "2 Task Definitions and Evidence Boundary")
    add_heading(doc, "2.1 Detection, Re-Identification, and Human-Intrusion Alerting", 2)
    add_body(doc, "Detection produces boxes and category hypotheses for animals, people, and vehicles. Individual ReID maps an animal crop to an identity representation, but must allow the possibility that the query belongs to a previously unseen individual. Human-intrusion alerting combines detections with local rules such as co-occurrence, location, and timestamp. It is deliberately described as alerting because a single visual detection does not infer motive, authorisation, or criminal behaviour [9].")
    add_heading(doc, "2.2 Day-Night Processing", 2)
    add_body(doc, "The prototype applies Contrast Limited Adaptive Histogram Equalization (CLAHE) to the L channel of colour images and to grayscale imagery when appropriate. CLAHE improves local contrast; it does not by itself establish RGB-to-infrared domain adaptation. Texture, sensor noise, and missing spectral information can still change substantially at night. Accordingly, this paper treats CLAHE as a low-compute preprocessing baseline that must be compared with modality-specific, feature-level, or domain-adaptation approaches in controlled experiments [3, 19].")
    add_heading(doc, "2.3 Open-Set Identity Decisions", 2)
    add_body(doc, "A closed-set classifier assumes that every query identity is known during training. EcoVision instead uses a similarity threshold for same-species candidate matching: a confident match can update an existing profile, while a score below the active threshold creates a candidate for human review. A trained checkpoint can yield 512-dimensional embeddings; when the checkpoint is unavailable, the prototype falls back to a deterministic demo embedding path. This fallback supports interface testing only and is not evidence of biological identity accuracy.")

    add_heading(doc, "3 EcoVision Prototype Architecture")
    doc.add_picture(str(figure_path), width=Cm(16.1))
    add_caption(doc, "Fig. 1. Implemented orchestration and validation boundary in the EcoVision prototype.")
    add_body(doc, "Figure 1 separates implemented orchestration from claims that require measured evidence. The Node.js backend accepts images and supported videos, validates timestamps, media types, camera types, GPS inputs, and confidence overrides. A Python bridge performs image preprocessing and model inference. The backend stores model version, threshold, processing duration, normalized boxes, review state, and raw inference output with each event. JSON storage is available for a local prototype, while MongoDB is an optional persistence adapter.")
    add_body(doc, "For video, the service samples frames and retains a representative keyframe; its current video preprocessing metadata is a workflow placeholder rather than a measured per-frame CLAHE benchmark. For images, the OpenCV path writes an enhanced image and records luminance and contrast metadata. The system normalises all detection boxes to a 0-100 percentage coordinate system before the frontend renders overlays.")

    add_heading(doc, "4 Implemented Components and Current Limitations")
    add_table(doc,
        ["Component", "Implemented in repository", "Evidence currently available", "Limitation to report"],
        [
            ["Preprocessing", "OpenCV CLAHE bridge; colour L-channel and grayscale paths", "Source implementation and per-event metadata", "No controlled day-versus-IR ReID comparison"],
            ["Object detection", "YOLOv8 invocation, class mapping, threshold controls, box validation", "Baseline yolov8n weights are checked in", "Fine-tuned wildlife weights and benchmark report are not bundled"],
            ["Animal ReID", "Candidate profiles, cosine comparison, merge/split review controls, train/evaluate scripts", "Thresholded workflow and 512-d checkpoint interface", "ResNet-50 checkpoint is absent; fallback is demo-only"],
            ["Alerting", "High-threat rule, triage state, Telegram and SMTP adapters", "Mock alert mode and dispatch logs", "No live field delivery or response-time validation"],
            ["Evaluation", "Detection and ReID metric scripts; gold-dataset export", "Metric definitions and export workflow", "No report file or external held-out dataset is checked in"],
        ],
        [2.7, 4.0, 4.0, 4.0])
    add_caption(doc, "Table 1. Repository-grounded status; absent artefacts are not treated as completed validation.")
    add_body(doc, "The detection service first resolves a threshold from global, camera-type, or species configuration. It then invokes YOLOv8 and maps raw classes to the prototype taxonomy. If inference cannot run, or if selected demo assets yield no detections, a deterministic demo path can populate the interface. This behaviour must be visible in evaluation logs, because it is unsuitable for measuring detector quality. A future benchmark should reject fallback-produced events or tag them separately.")
    add_body(doc, "The ReID service restricts matching to active profiles with the same species and compatible embedding dimension. Candidate creation is safer than forcing a low-similarity query into a known identity, but threshold selection requires calibration. Rank-1, Rank-5, mAP, verification error, and unknown-rejection error must be reported on identity-disjoint query/gallery splits; a high score on non-disjoint images can overstate practical identification ability [15-18].")

    add_heading(doc, "5 Evaluation Protocol for the Next Prototype Stage")
    add_heading(doc, "5.1 Dataset Roles", 2)
    add_table(doc,
        ["Dataset / source", "Suitable task", "Useful annotations", "Restriction"],
        [
            ["Caltech Camera Traps / LILA BC [11]", "Detection, empty-frame filtering, camera-shift testing", "Animal categories and bounding boxes", "Not an individual-identity benchmark"],
            ["Snapshot Serengeti / LILA BC", "Species and camera-trap robustness", "Sequences, labels, varied field conditions", "Sequence labels can differ from individual-frame content"],
            ["ATRW [16, 17]", "Tiger ReID and pose-aware matching", "Identity, boxes, pose/keypoint information", "Species- and domain-specific; not an open-set field guarantee"],
            ["Authorised local camera-trap set", "Final detection, ReID, and alert calibration", "Site, camera, day/night, reviewer labels", "Requires permission, data governance, and identity verification"],
        ],
        [3.4, 3.9, 4.5, 3.0])
    add_caption(doc, "Table 2. Dataset roles should not be conflated across detection, species recognition, and individual ReID.")
    add_body(doc, "A valid detector evaluation should use a camera- or location-disjoint split and report precision, recall, mAP@0.50, mAP@0.50:0.95, per-class outcomes, and false positives per camera. A valid ReID evaluation should hold out identities, avoid matching the same camera burst in query and gallery, report Rank-1, Rank-5, and mAP, and add an explicit unknown-identity rejection analysis. Day/night evaluation should compare modality groups and report confidence intervals or repeated splits. Metrics from different datasets, identities, and splits should not be pooled as directly comparable.")
    add_heading(doc, "5.2 Evaluation Outputs Already Supported", 2)
    add_body(doc, "The repository includes scripts to prepare a site-stratified 80/10/10 YOLO-format dataset, train a detector, compute detection metrics, train or evaluate a ReID model, and export confirmed/rejected reviewer outcomes to a gold dataset. The dashboard can expose a confusion matrix, per-class summaries, and camera false-positive counts when benchmark reports or reviewed events exist. These are measurement hooks, not reported results in this paper because the necessary held-out reports are not committed with the repository.")

    add_heading(doc, "6 Human Review, Alerting, and Responsible Operation")
    add_body(doc, "EcoVision's review workflow intentionally keeps identity and incident decisions separate. A reviewer may confirm an animal profile, merge likely duplicate profiles, split incorrect groupings, update notes, or reject a false-positive event. An event with wildlife plus a human or vehicle can be categorised as high threat and placed in the ranger triage queue; a human or vehicle alone is medium threat, and wildlife-only events are low threat. These are configurable operational priorities, not allegations of poaching.")
    add_body(doc, "Alert delivery defaults to mock mode. Telegram and SMTP delivery can be configured, but the present repository does not demonstrate external delivery reliability, ranger response time, data retention controls, face or plate redaction, access roles, or a field power budget. Sensitive species coordinates and images of people require restricted handling. These requirements belong to pilot deployment, not to the prototype's validated capability.")

    add_heading(doc, "7 Discussion and Research Roadmap")
    add_body(doc, "The prototype is strongest as a traceable integration surface: it turns media, model outputs, candidate identity decisions, reviewer feedback, and incident state into one auditable event workflow. It is not yet a field-ready edge system. A model that is theoretically lightweight has not established latency, memory, heat, or power performance on a Raspberry Pi, Jetson, or solar-powered deployment. Likewise, CLAHE has not established cross-modal feature alignment, and a configured similarity threshold has not established robust open-set recognition.")
    add_bullet(doc, "Short term: commit trained weights only with a versioned dataset manifest, held-out metrics, threshold-calibration plots, and an explicit marker separating real inference from fallback output.")
    add_bullet(doc, "Medium term: evaluate camera-, location-, identity-, and time-disjoint splits; compare CLAHE with no enhancement and stronger feature-level adaptation baselines; measure false-alert burden by camera.")
    add_bullet(doc, "Long term: benchmark end-to-end latency, memory, energy, connectivity loss, alert delivery, and reviewer agreement in an authorised field pilot with privacy and access controls.")

    add_heading(doc, "8 Prototype Implementation Details")
    add_heading(doc, "8.1 Event Lifecycle and Metadata", 2)
    add_body(doc, "The backend receives a multipart media upload together with a location, timestamp, camera type, optional GPS coordinates, and an optional confidence override. Validation rejects unsupported media types, oversized files, malformed timestamps, invalid camera types, out-of-range thresholds, and invalid geographic inputs before an event is created. The event lifecycle is intentionally explicit: uploaded media is preprocessed, passed to detection, enriched with an identity decision, classified for operational priority, persisted, and then exposed to a reviewer. This order allows downstream users to inspect the model context rather than receiving an isolated label.")
    add_body(doc, "Each stored event can retain the original filename, image or keyframe path, media type, duration where available, capture location, GPS estimate, timestamp, camera type, preprocessing record, normalised detections, primary animal identity, review state, triage state, inference metadata, raw inference output, and free-text notes. Inference metadata includes a model-version field, active confidence threshold, processing duration, and execution device label. Schema validation constrains geometry and recognised review states. These fields make it possible to identify what produced a result, even when a later model or threshold configuration changes.")
    add_heading(doc, "8.2 Reviewer Interfaces", 2)
    add_body(doc, "The React frontend exposes event cards with bounding-box overlays, a ranger triage queue, a hotspot map, animal profile panels, and an evaluation panel. Reviewer actions are not cosmetic controls: confirming or rejecting an event changes the feedback available to the gold-dataset exporter; confirming, merging, and splitting animal profiles changes the candidate identity gallery; and triage transitions record whether an operational alert is open, acknowledged, dispatched, or resolved. The user interface therefore supports a human-in-the-loop workflow rather than presenting raw model labels as final truth.")
    add_body(doc, "The animal-profile flow supports a useful safety property. A low-similarity crop produces a candidate identity rather than overwriting a confirmed identity. Reviewers may later confirm a candidate, merge duplicate candidates into a target profile, or split incorrectly grouped events into a new profile. A merge averages compatible embeddings only after a reviewer chooses the source and target profiles. The interface should display the active match threshold, the closest candidate, the source model, and whether the event used fallback behaviour so that a reviewer understands the basis of a suggested identity.")
    add_heading(doc, "8.3 Configurable Decision Rules", 2)
    add_body(doc, "Detection thresholds can be configured globally and can be overridden by camera type or species. This accommodates the fact that a false positive near an access road may have a different operational cost from a missed sighting near a waterhole. Threshold adjustment is not a substitute for recalibration: every change should be associated with the data, camera, class, and review outcome that motivated it. The backend also exposes model configuration routes that report the resolved detector and ReID weight paths and whether those files are present.")
    add_table(doc,
        ["Stage", "Input", "Persisted evidence", "Review or control point"],
        [
            ["Ingestion", "Image/video and capture metadata", "Media path, timestamp, location, camera type", "Media, timestamp, size, and GPS validation"],
            ["Preprocessing", "Decoded image", "Method, CLAHE parameters, luminance, contrast, processing time", "Distinguish OpenCV execution from fallback"],
            ["Detection", "Enhanced image or frame", "Boxes, labels, confidence, threshold, model version, raw output", "Per-camera/species threshold control"],
            ["Identity", "Animal crop and candidate gallery", "Identity or candidate, similarity, embedding model and dimension", "Confirm, merge, split, or retain as candidate"],
            ["Triage", "Event detections and context", "Threat level, triage state, alert dispatch log", "Human review before field action"],
        ],
        [2.6, 3.5, 6.2, 4.0])
    add_caption(doc, "Table 3. Event evidence remains attached to the point at which a reviewer can question or correct it.")

    add_heading(doc, "9 Training and Evaluation Protocol")
    add_heading(doc, "9.1 Detector Training", 2)
    add_body(doc, "The repository contains a dataset-preparation utility for YOLO-format training data and training utilities for wildlife classes including tiger, elephant, rhino, leopard, deer, human, and vehicle. The intended 80/10/10 split must be site-stratified rather than a random image split. Training augmentation may include mosaic, brightness changes, and grayscale or infrared-style transformations, but augmentation provenance should be recorded because synthetic transformations do not replace samples from real night cameras. Baseline comparison should use the checked-in COCO-pretrained yolov8n model, while the fine-tuned comparison should run only after a versioned wildlife checkpoint exists.")
    add_body(doc, "Detector reporting should include the number of images and boxes by class, the number of sites and cameras in each split, input resolution, confidence and IoU settings, model size, compute device, and the complete precision-recall curve. A single mAP number is insufficient for a safety-relevant workflow. Per-class outcomes and false positives per camera reveal whether a model achieves an acceptable trade-off on human, vehicle, and wildlife categories. Frames with no target object must also be preserved because empty-frame false positives can dominate operational review burden.")
    add_heading(doc, "9.2 ReID Training and Open-Set Calibration", 2)
    add_body(doc, "The ReID utilities define a ResNet-50 embedding model with 512-dimensional L2-normalised features and support batch-hard triplet or Siamese cosine losses. They also include a query/gallery evaluator for Rank-1, Rank-5, and mean average precision. These measurements become meaningful only after the gallery and query partitions are identity-disjoint, and preferably camera-disjoint for at least one reported protocol. If the same animal appears in both training and test under nearly identical conditions, high retrieval scores can reflect memorised background or burst-level overlap rather than generalisable identity cues.")
    add_body(doc, "Open-set deployment requires more than ranking. The evaluator should construct queries from both enrolled and unenrolled individuals, sweep the match threshold, and report false-accept and false-reject rates along with coverage. The deployment threshold should be selected on a validation set, frozen, and then applied once to the held-out test set. Candidate profiles are a practical interface for uncertain cases, but their benefit should be assessed using reviewer workload, candidate precision, and the number of incorrect automatic merges avoided.")
    add_heading(doc, "9.3 Edge and Service Measurements", 2)
    add_body(doc, "End-to-end latency should be measured from media availability to persisted event, not only inside a neural-network call. Report decode time, preprocessing time, detector time, crop or embedding time, database write time, alert-dispatch time, and a percentile summary over many representative images. Memory use, peak device temperature, battery discharge, and network availability should be reported for the actual hardware. Until that experiment is run, the term edge-ready should be avoided.")
    add_table(doc,
        ["Evaluation axis", "Primary measure", "Split / condition", "Do not infer"],
        [
            ["Detection", "Precision, recall, mAP@50, mAP@50:95", "Camera/location-disjoint test set", "Field accuracy from demo images"],
            ["ReID", "Rank-1, Rank-5, mAP, verification error", "Identity- and camera-disjoint query/gallery", "Open-set performance from closed-set rank"],
            ["Unknown identity", "False accept/reject, AUROC or operating curve", "Known and unenrolled individual queries", "A fixed threshold is universally safe"],
            ["Day/night", "Metric difference by modality and confidence interval", "Predefined RGB, IR, thermal groups", "CLAHE alone performs adaptation"],
            ["Operations", "P50/P95 latency, memory, energy, alert delivery", "Named hardware and network conditions", "A lightweight model is deployment-ready"],
        ],
        [3.0, 4.0, 5.2, 4.1])
    add_caption(doc, "Table 4. Evaluation claims must state the split and operating condition that produced them.")

    add_heading(doc, "10 Literature Positioning and Related Systems")
    add_body(doc, "Camera-trap recognition research repeatedly shows that models trained at one site can degrade when camera viewpoints, backgrounds, seasons, or species mixtures change [2, 11]. This motivates EcoVision's emphasis on camera-aware evaluation, threshold traceability, and reviewer feedback rather than a single aggregate accuracy claim. General animal detection pipelines can reduce manual review volume [1, 12], but they do not by themselves establish individual identity. Individual ReID literature focuses heavily on animals with distinctive visual markings, such as tigers and zebras, and reports challenges from pose, occlusion, and sparse sightings [13, 14, 16, 17, 20].")
    add_body(doc, "Thermal and infrared monitoring can extend observation into low-light settings, but it changes the visual signal available to a model. BIRDSAI provides a valuable example of person and animal detection in aerial thermal video, yet its sensor geometry differs from a ground-level camera trap [9]. Elephant studies indicate that night footage may support individual recognition when persistent anatomical markers are visible, but this should not be extrapolated to every species or camera configuration [19]. These findings support modality-stratified testing, not a blanket statement that day and night inputs are interchangeable.")
    add_body(doc, "OpenAnimals and WildlifeDatasets highlight the value of shared ReID tooling and multi-species benchmarks [8, 18]. EcoVision adopts the associated design principle of preserving embeddings, identity decisions, and review outcomes, while limiting its current claim to a candidate workflow. It does not report that its fallback similarity function or absent checkpoint matches the performance of those published systems. The appropriate next step is to train and evaluate on authorised species-specific data, then compare the candidate workflow against a closed-set classification baseline and a no-ReID review workflow.")
    add_body(doc, "The system also draws from edge-AI and IoT literature, which motivates local filtering and compact event transmission under limited connectivity [5, 7]. However, an inference path implemented on a workstation is not a power or thermal measurement on an embedded board. The paper therefore uses the literature to define a deployment experiment, not to assert that the present web prototype has achieved multi-month autonomous operation.")

    add_heading(doc, "11 Reproducibility, Data Governance, and Audit Trail")
    add_body(doc, "A reproducible prototype paper needs to distinguish code availability from reproducible model performance. The repository already separates the web application, backend services, detector-training utilities, ReID-training utilities, tests, and sample media. The next release should add immutable dataset manifests, source licences, annotation guidelines, dataset hashes, training configuration files, random seeds, package versions, hardware details, and the exact committed model weights. A benchmark report without this context is difficult to interpret and cannot establish whether a model generalises beyond a demonstration set.")
    add_body(doc, "For object detection, the dataset manifest should record each image or video identifier, location or camera identifier, timestamp bucket, source, class labels, bounding boxes, and split assignment. The split must be created at the camera or location level, rather than randomly at the image level, so visually near-duplicate frames from the same deployment do not appear in training and test subsets. For videos, all frames from the same clip should remain in a single split. This prevents overly optimistic estimates caused by background and burst-sequence leakage.")
    add_body(doc, "For animal ReID, every record should include a verified individual identity, species, camera identifier, capture date, viewpoint or pose where available, and a consent or source-rights record. Query/gallery evaluation should suppress same-identity samples captured by the same camera in the same burst. The test protocol should define which identities are known at enrolment and which identities are held out as unknown. Unknown-animal queries should be scored with a rejection metric, not silently mapped to the nearest profile.")
    add_body(doc, "The reviewer feedback loop is also a data-governance boundary. A confirmed event can provide a positive detection or profile example; a rejected event can become a hard negative; and an unresolved candidate must not be treated as ground truth. Gold-dataset export should therefore record reviewer role, timestamp, decision reason, source event, model version, and whether an event originated from real inference or a demo fallback. Manual corrections are valuable but require a second-review or adjudication path before they enter model training.")
    add_table(doc,
        ["Artifact", "Minimum record", "Why it matters"],
        [
            ["Training manifest", "Dataset version, source, class mapping, annotation guide, split seed", "Makes data composition and leakage checks reproducible"],
            ["Model release", "Weights checksum, architecture, package versions, training configuration", "Connects reported metrics to a specific executable model"],
            ["Evaluation run", "Dataset split, thresholds, device, date, raw predictions, metrics", "Prevents selective reporting and permits error analysis"],
            ["Reviewer decision", "Event ID, reviewer role, action, rationale, timestamp", "Keeps feedback auditable before it becomes training data"],
            ["Alert dispatch", "Rule version, channel mode, delivery result, escalation state", "Separates prototype notification logic from operational reliability"],
        ],
        [3.3, 7.0, 5.5])
    add_caption(doc, "Table 5. Minimum artefacts needed for reproducible model and reviewer evidence.")

    add_heading(doc, "12 Comparative Evidence and Design Rationale")
    add_body(doc, "Wildlife-monitoring literature offers useful components but does not justify copying a single model into a new reserve. Camera-trap detection studies demonstrate that background shift between locations can markedly affect performance [2, 11, 12]. Animal ReID studies demonstrate the usefulness of individual markings and metric embeddings, while also showing that identity consistency is affected by pose, occlusion, species morphology, and camera conditions [6, 13, 14, 16-18]. Thermal and nocturnal datasets are valuable for person/animal detection, but their sensors and viewing geometry can differ from fixed ground camera traps [9]. The prototype therefore treats these sources as evaluation inputs rather than as evidence that one deployment setting transfers to another.")
    add_body(doc, "The design selects a single-stage detector because it can provide object localisation and class hypotheses in one inference stage, which is a sensible starting point for constrained deployment. That choice does not imply a measured latency advantage in EcoVision: a valid comparison must specify input resolution, batch size, runtime, precision mode, accelerator, thermal state, and sustained rather than one-off throughput. Faster two-stage detectors, compact classifiers, and different YOLO variants remain legitimate baselines if they meet the target error and energy constraints.")
    add_body(doc, "Metric learning is selected for the ReID interface because an embedding space permits nearest-neighbour comparison and candidate review without requiring every future identity to be known at initial training. Triplet loss is one possible objective, but the repository should compare it against alternatives such as contrastive objectives, hard-negative mining, proxy objectives, angular-margin losses, and pretrained visual embeddings. The choice should be evaluated separately for patterned species, where coat texture gives strong visual cues, and species whose stable identity features are more subtle.")
    add_body(doc, "The decision to retain CLAHE in the prototype is similarly narrow. CLAHE is inexpensive and offers a transparent local-contrast baseline. It can, however, amplify noise and cannot recover information that a low-light or infrared image never captured. The proposed study should compare raw input, grayscale conversion, CLAHE, histogram matching, and one feature-level or modality-aware baseline. The comparison should report both detection and ReID outcomes, because a preprocessing step can improve box contrast while degrading identity cues.")
    add_table(doc,
        ["Design question", "Prototype position", "Evidence still required"],
        [
            ["Can the detector generalise across sites?", "Configuration supports per-camera thresholds and review feedback", "Location-disjoint evaluation and per-camera false-positive analysis"],
            ["Can an unseen animal be rejected?", "Below-threshold matches become candidate profiles", "Known-versus-unknown calibration curve, false accept/reject rates"],
            ["Does CLAHE bridge day/night differences?", "Used only as a contrast baseline", "Paired or stratified day/night detector and ReID experiment"],
            ["Can an alert drive a field response?", "Triage and mock/live adapters are implemented", "Delivery reliability, response-time, and human-factor study"],
            ["Can the workflow run at the edge?", "Service boundaries permit deployment experimentation", "Measured latency, memory, energy, heat, and connectivity tests"],
        ],
        [4.8, 5.5, 5.5])
    add_caption(doc, "Table 6. The prototype design does not substitute for the experiments needed to answer deployment questions.")

    add_heading(doc, "13 Deployment Model and Failure Handling")
    add_body(doc, "EcoVision can be deployed as a local workstation prototype, a connected server, or the control surface for future edge workers. These options should be kept distinct. The local prototype uses a JSON data store by default and can use MongoDB when configured. It accepts uploaded media synchronously, creates a structured event, and makes the result available to the frontend. This is suitable for demonstration and controlled testing, but it is not a queue-backed, fault-tolerant ingestion architecture for a field fleet of cameras.")
    add_body(doc, "A field-ready architecture would separate capture, inference, event persistence, alert dispatch, and dashboard rendering. The edge node would cache media and event records locally while connectivity is unavailable, submit compact signed event payloads when a link becomes available, and avoid treating an undelivered message as a completed response. A backend worker queue should protect the API from lengthy model jobs or batch uploads. Object storage and database records should use stable identifiers so that a detection crop, its original media, its model version, and its reviewer decision remain connected.")
    add_body(doc, "Failure modes must be visible in both the interface and the paper. Examples include unreadable media, unavailable Python dependencies, missing model weights, zero detections, inference timeouts, invalid geometry, network failure, duplicate uploads, and a candidate profile that is later split. The current backend already has fallback paths for selected demonstration scenarios. Those fallbacks should be logged prominently and should not silently enter model-performance reports. A deployment dashboard should show the active weights, whether the model is fine-tuned or baseline, whether ReID weights exist, and whether alerts are mock or live.")
    add_body(doc, "Operationally, a human-intrusion alert is an invitation to review context, not an automated accusation. Policies should define authorised personnel, camera maintenance activity, ranger patrols, data retention, access logging, sensitive-species location masking, and escalation ownership. The prototype can help organise evidence, but final action remains a trained human decision. This distinction protects both wildlife operations and the people whose images may be captured.")
    add_heading(doc, "14 Conclusion")
    add_body(doc, "EcoVision demonstrates how camera-trap ingestion, contrast enhancement, YOLOv8 detection, candidate-oriented animal ReID, human review, and rule-based human-intrusion triage can be connected in one prototype. The revised evidence boundary is central: the repository implements several integration paths and evaluation scripts, while fine-tuned model quality, open-set calibration, day-night generalisation, edge latency, and live operational impact remain unvalidated. Framing these gaps explicitly makes the prototype a more credible foundation for a conference submission and a defensible basis for the next evaluation phase.")

    add_heading(doc, "References")
    refs = [
        "[1] J. Parham et al., \"An animal detection pipeline for identification,\" in WACV, 2018, pp. 1075-1083.",
        "[2] S. Schneider, G. W. Taylor, and S. Kremer, \"Deep learning object detection methods for ecological camera trap data,\" in CRV, 2018, pp. 321-328.",
        "[3] A. M. Reza, \"Realization of the contrast limited adaptive histogram equalization (CLAHE) for real-time image enhancement,\" Journal of VLSI Signal Processing Systems, vol. 38, no. 1, pp. 35-44, 2004.",
        "[4] J. Chappidi and D. M. Sundaram, \"Novel animal detection system: Cascaded YOLOv8 with adaptive preprocessing and feature extraction,\" IEEE Access, vol. 12, 2024.",
        "[5] R. G. Sangeetha et al., \"Unmanned aerial surveillance and tracking system in forest areas for poachers and wildlife,\" IEEE Access, vol. 12, 2024.",
        "[6] Z. He et al., \"Animal re-identification algorithm for posture diversity,\" in ICASSP, 2023, pp. 1-5.",
        "[7] K. V. Reddy et al., \"Edge AI in sustainable farming: Deep learning-driven IoT framework to safeguard crops from wildlife threats,\" IEEE Access, vol. 12, 2024.",
        "[8] S. Hou et al., \"OpenAnimals: Revisiting person re-identification for animals towards better generalization,\" in ICCV, 2025, pp. 14369-14379.",
        "[9] E. Bondi et al., \"BIRDSAI: A dataset for detection and tracking in aerial thermal infrared videos,\" in WACV, 2020, pp. 1747-1756.",
        "[10] B. Bizu et al., \"Animal detection and classification from camera trap images using residual neural networks,\" Applied and Computational Engineering, vol. 30, pp. 38-45, 2024.",
        "[11] S. Beery, G. Van Horn, and P. Perona, \"Recognition in terra incognita,\" in ECCV, 2018, pp. 472-489. Dataset resources: LILA BC.",
        "[12] S. Beery, D. Morris, and S. Yang, \"Efficient pipeline for camera trap image review,\" arXiv:1907.06772, 2019.",
        "[13] S. Schneider et al., \"Past, present and future approaches using computer vision for animal re-identification from camera trap data,\" Methods in Ecology and Evolution, vol. 10, no. 4, pp. 461-470, 2019.",
        "[14] M. Vidal et al., \"Perspectives on individual animal identification from biology and computer vision,\" Integrative and Comparative Biology, vol. 61, no. 3, pp. 900-916, 2021.",
        "[15] F. Schroff, D. Kalenichenko, and J. Philbin, \"FaceNet: A unified embedding for face recognition and clustering,\" in CVPR, 2015, pp. 815-823.",
        "[16] S. Li et al., \"ATRW: A benchmark for Amur tiger re-identification in the wild,\" arXiv:1906.05586, 2019.",
        "[17] N. Liu et al., \"Pose-guided complementary features learning for Amur tiger re-identification,\" in ICCV Workshops, 2019, pp. 286-293.",
        "[18] V. Cermak et al., \"WildlifeDatasets: An open-source toolkit for animal re-identification,\" in WACV, 2024, pp. 5941-5951.",
        "[19] S. Montero-De La Torre et al., \"Day and night camera trap videos are effective for identifying individual wild Asian elephants,\" PeerJ, vol. 11, e15130, 2023.",
        "[20] M. Lahiri et al., \"Biometric animal databases from field photographs: Identification of individual zebra in the wild,\" in ICMR, 2011.",
        "[21] T.-Y. Lin et al., \"Microsoft COCO: Common objects in context,\" in ECCV, 2014, pp. 740-755.",
        "[22] A. Sahoo et al., \"EcoVision source repository,\" GitHub repository, https://github.com/Aditi-03111/EcoVision, accessed December 2026.",
    ]
    for ref in refs:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(1)
        p.paragraph_format.left_indent = Cm(0.35)
        p.paragraph_format.first_line_indent = Cm(-0.35)
        r = p.add_run(ref)
        r.font.name = "Times New Roman"
        r.font.size = Pt(8.5)

    for sec in doc.sections:
        footer = sec.footer.paragraphs[0]
        footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
        fr = footer.add_run("EcoVision prototype manuscript")
        fr.font.name = "Times New Roman"
        fr.font.size = Pt(8)
    doc.save(DOCX_OUT)
    print(DOCX_OUT)


if __name__ == "__main__":
    main()
