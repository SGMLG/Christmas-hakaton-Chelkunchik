"""Generate or edit reference images via the Gemini Interactions API."""

from __future__ import annotations

import argparse
import base64
import mimetypes
import os
from pathlib import Path
import sys
from typing import Any

from google import genai


DEFAULT_MODEL = "gemini-nano-banana-2.1"
DEFAULT_ASPECT_RATIO = "1:1"
DEFAULT_IMAGE_SIZE = "1K"
ENV_LOCAL_PATH = Path(".env.local")


def load_api_key() -> str:
    """Resolve GEMINI_API_KEY from environment or optional .env.local."""
    if env_key := os.environ.get("GEMINI_API_KEY", "").strip():
        return env_key

    if ENV_LOCAL_PATH.is_file():
        for raw_line in ENV_LOCAL_PATH.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            if name.strip() == "GEMINI_API_KEY":
                cleaned = value.strip().strip('"').strip("'")
                if cleaned:
                    return cleaned

    raise RuntimeError(
        "GEMINI_API_KEY is not set. Set it in your Windows environment or .env.local."
    )


def infer_mime_type(path: Path, explicit: str | None = None) -> str:
    """Determine image MIME type from explicit override or file suffix."""
    if explicit:
        return explicit
    suffix = path.suffix.lower()
    if suffix in {".jpg", ".jpeg"}:
        return "image/jpeg"
    if suffix == ".png":
        return "image/png"
    if suffix == ".webp":
        return "image/webp"
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "image/png"


def build_input_payload(prompt: str, ref_paths: list[Path]) -> str | list[dict[str, Any]]:
    """Build string or multimodal input payload for client.interactions.create."""
    if not ref_paths:
        return prompt

    items: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for ref_path in ref_paths:
        if not ref_path.is_file():
            raise FileNotFoundError(f"Reference image not found: {ref_path}")
        raw_bytes = ref_path.read_bytes()
        items.append(
            {
                "type": "image",
                "data": base64.b64encode(raw_bytes).decode("utf-8"),
                "mime_type": infer_mime_type(ref_path),
            }
        )
    return items


def parse_args(argv: list[str]) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Generate or edit game reference images via Gemini Interactions API."
    )
    parser.add_argument("prompt", help="Text prompt describing the image to generate/edit.")
    parser.add_argument(
        "-r",
        "--ref",
        action="append",
        default=[],
        type=Path,
        help="Optional reference image path (repeatable).",
    )
    parser.add_argument(
        "-o",
        "--out",
        required=True,
        type=Path,
        help="Output image file path (e.g. references/mice/05_mouse_king.jpg).",
    )
    parser.add_argument("-m", "--model", default=DEFAULT_MODEL, help="Gemini image model ID.")
    parser.add_argument(
        "--aspect-ratio",
        default=DEFAULT_ASPECT_RATIO,
        help="Aspect ratio (e.g. 1:1, 16:9, 3:4).",
    )
    parser.add_argument(
        "--size",
        default=DEFAULT_IMAGE_SIZE,
        help="Image size (e.g. 1K, 2K, 4K).",
    )
    parser.add_argument(
        "--mime-type",
        default=None,
        help="Explicit output MIME type (defaults to extension of --out).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate API key, inputs, and request metadata without calling the API.",
    )
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    """Run image generation request and write output image to disk."""
    args = parse_args(argv)
    try:
        api_key = load_api_key()
        payload_input = build_input_payload(args.prompt, args.ref)
        output_mime = infer_mime_type(args.out, args.mime_type)
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    if args.dry_run:
        ref_count = len(args.ref)
        print(
            f"Dry run OK: model={args.model}, refs={ref_count}, "
            f"aspect_ratio={args.aspect_ratio}, size={args.size}, "
            f"mime_type={output_mime}, out={args.out}"
        )
        return 0

    try:
        client = genai.Client(api_key=api_key)
        interaction = client.interactions.create(
            model=args.model,
            input=payload_input,
            response_format={
                "type": "image",
                "mime_type": output_mime,
                "aspect_ratio": args.aspect_ratio,
                "image_size": args.size,
            },
        )
        output_image = getattr(interaction, "output_image", None)
        if not output_image or not getattr(output_image, "data", None):
            raise RuntimeError("API completed without returning output_image.data.")
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_bytes(base64.b64decode(output_image.data))
        print(f"Saved: {args.out}")
        return 0
    except Exception as exc:
        msg = str(exc)
        print(f"Generation failed: {msg}", file=sys.stderr)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "Free Tier" in msg:
            print(
                "Hint: Gemini image generation models require a Paid Tier (Tier 1) billing "
                "account linked in Google AI Studio: https://aistudio.google.com/rate-limit",
                file=sys.stderr,
            )
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
