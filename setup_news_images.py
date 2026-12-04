"""Download the Unsplash images used by the News & Updates page."""

from pathlib import Path
from urllib.request import Request, urlopen


BASE_DIR = Path(__file__).resolve().parent
IMAGE_DIR = BASE_DIR / "static" / "news_images"
IMAGES = {
    "admission.jpg": (
        "university admission",
        "https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=900&q=82",
    ),
    "scholarship.jpg": (
        "scholarship books",
        "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=900&q=82",
    ),
    "exams.jpg": (
        "exam paper",
        "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=900&q=82",
    ),
    "career.jpg": (
        "career internship",
        "https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=900&q=82",
    ),
    "hero_banner.jpg": (
        "university building banner",
        "https://images.unsplash.com/photo-1564981797816-1043664bf78d?auto=format&fit=crop&w=1800&q=85",
    ),
}


def main():
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)

    for filename, (keyword, image_url) in IMAGES.items():
        request = Request(
            image_url,
            headers={"User-Agent": "CareerFinderAI-NewsAssets/1.0"},
        )
        with urlopen(request, timeout=30) as response:
            content_type = response.headers.get_content_type()
            if content_type != "image/jpeg":
                raise RuntimeError(
                    f"Expected a JPEG for '{keyword}', received {content_type}."
                )
            image_data = response.read()

        if not image_data:
            raise RuntimeError(f"Unsplash returned an empty image for '{keyword}'.")

        image_path = IMAGE_DIR / filename
        image_path.write_bytes(image_data)
        print(f"Downloaded {keyword}: {image_path} ({len(image_data)} bytes)")


if __name__ == "__main__":
    main()
