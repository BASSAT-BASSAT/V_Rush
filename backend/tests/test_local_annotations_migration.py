"""Local annotation schema v1 → v2 migration."""

from __future__ import annotations

from app.services.local_annotations import migrate_project_document


def test_migrate_legacy_reid_project_preserves_boxes_and_identities() -> None:
    legacy = {
        "id": "legacy-1",
        "videoName": "clip.mp4",
        "width": 640,
        "height": 480,
        "identities": {
            "person_1": {
                "id": "person_1",
                "displayName": "Person 1",
                "className": "person",
                "color": "#ff3838",
                "caption": "Red hoodie",
            }
        },
        "frames": [
            {
                "frameIndex": 0,
                "timestampSec": 0.0,
                "boxes": [
                    {
                        "id": "b1",
                        "className": "person",
                        "reidId": "person_1",
                        "bbox": [1, 2, 3, 4],
                        "confidence": 0.9,
                        "source": "yolo26",
                        "caption": "",
                    }
                ],
            }
        ],
    }

    migrated = migrate_project_document(legacy)
    assert migrated["schemaVersion"] == 2
    assert migrated["imageCaption"] == ""
    assert migrated["tags"] == []
    assert migrated["identities"]["person_1"]["caption"] == "Red hoodie"
    assert migrated["frames"][0]["boxes"][0]["reidId"] == "person_1"
    assert migrated["frames"][0]["segmentations"] == []
    assert migrated["frames"][0]["caption"] == ""
    assert migrated["frames"][0]["tags"] == []
