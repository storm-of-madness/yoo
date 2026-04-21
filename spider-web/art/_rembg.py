"""Remove background from a PNG using rembg (local ONNX model).
Usage: py _rembg.py <input.png> <output.png>
Overwrite-safe: write to a temp file then replace.
"""
import sys, os, tempfile
from rembg import remove
from PIL import Image

def main():
    if len(sys.argv) < 3:
        print("usage: _rembg.py <in> <out>", file=sys.stderr); sys.exit(1)
    src, dst = sys.argv[1], sys.argv[2]
    img = Image.open(src).convert("RGBA")
    out = remove(img)
    fd, tmp = tempfile.mkstemp(suffix=".png", dir=os.path.dirname(dst) or ".")
    os.close(fd)
    out.save(tmp, "PNG")
    os.replace(tmp, dst)
    print(f"[rembg] {src} -> {dst} ({out.size[0]}x{out.size[1]}, mode={out.mode})")

if __name__ == "__main__":
    main()
