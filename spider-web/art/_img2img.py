"""Img2img via ComfyUI: upload a reference image, run KSampler with low denoise,
save the result. Usage:
  py _img2img.py <ref.png> <out.png> <positive> <negative> <width> <height> <denoise> <seed>
"""
import sys, os, json, time, urllib.request, urllib.parse, mimetypes, uuid

HOST = "http://127.0.0.1:8000"
CKPT = "DreamShaper_8_pruned.safetensors"

def http_post_multipart(url, fields, files):
    boundary = f"----ComfyBoundary{uuid.uuid4().hex}"
    body = []
    for name, value in fields.items():
        body.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n".encode())
    for name, (fname, data, ctype) in files.items():
        body.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{fname}\"\r\nContent-Type: {ctype}\r\n\r\n".encode())
        body.append(data)
        body.append(b"\r\n")
    body.append(f"--{boundary}--\r\n".encode())
    payload = b"".join(body)
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())

def http_post_json(url, obj):
    req = urllib.request.Request(url, data=json.dumps(obj).encode(), headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())

def http_get(url):
    with urllib.request.urlopen(url) as r:
        return r.read()

def main():
    ref, out, pos, neg, ws, hs, ds, ss = sys.argv[1:9]
    width, height = int(ws), int(hs)
    denoise = float(ds)
    seed = int(ss)

    with open(ref, "rb") as f:
        data = f.read()
    up = http_post_multipart(f"{HOST}/upload/image", {"overwrite": "true", "type": "input"},
                             {"image": (os.path.basename(ref), data, "image/png")})
    uploaded_name = up["name"]
    print(f"[upload] {ref} -> {uploaded_name}")

    wf = {
      "3":  {"class_type": "KSampler", "inputs": {
              "seed": seed, "steps": 28, "cfg": 7.0, "sampler_name": "dpmpp_2m", "scheduler": "karras",
              "denoise": denoise, "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0],
              "latent_image": ["10", 0]}},
      "4":  {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": CKPT}},
      "6":  {"class_type": "CLIPTextEncode", "inputs": {"text": pos, "clip": ["4", 1]}},
      "7":  {"class_type": "CLIPTextEncode", "inputs": {"text": neg, "clip": ["4", 1]}},
      "8":  {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
      "9":  {"class_type": "SaveImage", "inputs": {"images": ["8", 0], "filename_prefix": "sw_i2i"}},
      "10": {"class_type": "VAEEncode", "inputs": {"pixels": ["12", 0], "vae": ["4", 2]}},
      "11": {"class_type": "LoadImage", "inputs": {"image": uploaded_name}},
      "12": {"class_type": "ImageScale", "inputs": {
              "image": ["11", 0], "upscale_method": "lanczos",
              "width": width, "height": height, "crop": "center"}},
    }
    cid = str(uuid.uuid4())
    q = http_post_json(f"{HOST}/prompt", {"prompt": wf, "client_id": cid})
    pid = q["prompt_id"]
    print(f"[queued] prompt_id={pid} seed={seed} {width}x{height} denoise={denoise}")

    start = time.time()
    while True:
        h = json.loads(http_get(f"{HOST}/history/{pid}"))
        if pid in h and h[pid].get("outputs"):
            entry = h[pid]
            break
        if pid in h and h[pid].get("status", {}).get("status_str") == "error":
            print("[error]", json.dumps(h[pid]["status"], indent=2))
            sys.exit(2)
        if time.time() - start > 600:
            raise TimeoutError("600s timeout")
        time.sleep(2)

    imgs = None
    for nid, v in entry["outputs"].items():
        if v.get("images"):
            imgs = v["images"]; break
    if not imgs: raise RuntimeError("no images in outputs")
    inf = imgs[0]
    qs = urllib.parse.urlencode({"filename": inf["filename"], "subfolder": inf.get("subfolder", ""), "type": inf.get("type", "output")})
    bin_ = http_get(f"{HOST}/view?{qs}")
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with open(out, "wb") as f:
        f.write(bin_)
    print(f"[saved] {out} ({len(bin_)} bytes)")

if __name__ == "__main__":
    main()
