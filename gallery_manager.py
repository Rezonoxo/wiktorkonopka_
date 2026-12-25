import base64
import json
import mimetypes
import os
import re
import shutil
import subprocess
import threading
import webbrowser
from datetime import datetime, timezone
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
PHOTOS = ROOT / "photos"
TRASH = PHOTOS / ".trash"
ORDER_FILE = ROOT / "photos_order.json"
CATEGORIES_FILE = ROOT / "categories.json"
ALLOWED = {".jpg", ".jpeg", ".png", ".webp"}
MAX_REQUEST = 250 * 1024 * 1024
CATEGORY_LAYOUTS = {"masonry", "grid", "editorial"}

def setup():
    PHOTOS.mkdir(exist_ok=True); TRASH.mkdir(exist_ok=True)

def disk_photo_names():
    return {item.name for item in PHOTOS.iterdir() if item.is_file() and item.suffix.lower() in ALLOWED}

def load_order():
    try:
        value = json.loads(ORDER_FILE.read_text(encoding="utf-8"))
        return value if isinstance(value, list) else []
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return []

def save_order(order):
    temporary = ORDER_FILE.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(order, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(ORDER_FILE)

def reconcile_order():
    disk_names = disk_photo_names()
    order = [name for name in load_order() if isinstance(name, str) and name in disk_names]
    for name in sorted(disk_names - set(order), key=lambda value: value.lower()):
        order.append(name)
    save_order(order)
    return order

def append_to_order(names):
    order = reconcile_order()
    for name in names:
        if name not in order:
            order.append(name)
    save_order(order)

def replace_in_order(old_name, new_name):
    order = reconcile_order()
    order = [new_name if name == old_name else name for name in order]
    save_order(order)

def remove_from_order(name):
    order = reconcile_order()
    save_order([item for item in order if item != name])

def load_categories():
    try:
        value = json.loads(CATEGORIES_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    except (json.JSONDecodeError, OSError) as error:
        raise ValueError(f"Nie można odczytać kategorii: {error}") from error
    if not isinstance(value, list):
        raise ValueError("Plik kategorii musi zawierać listę.")
    return validate_categories(value)

def save_categories(categories):
    temporary = CATEGORIES_FILE.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(categories, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(CATEGORIES_FILE)

def validate_categories(value):
    if not isinstance(value, list):
        raise ValueError("Lista kategorii jest nieprawidłowa.")
    available = disk_photo_names()
    categories, identifiers = [], set()
    for category in value:
        if not isinstance(category, dict):
            raise ValueError("Dane kategorii są nieprawidłowe.")
        identifier = category.get("id")
        name = category.get("name")
        layout = category.get("layout")
        cover = category.get("cover", "")
        photos = category.get("photos", [])
        if not isinstance(identifier, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,49}", identifier):
            raise ValueError("Identyfikator kategorii jest nieprawidłowy.")
        if identifier in identifiers:
            raise ValueError("Identyfikatory kategorii muszą być unikalne.")
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
            raise ValueError("Nazwa kategorii musi mieć od 1 do 80 znaków.")
        if not isinstance(layout, str) or layout not in CATEGORY_LAYOUTS:
            raise ValueError("Wybierz jeden z dostępnych układów galerii.")
        if not isinstance(cover, str) or (cover and cover not in available):
            raise ValueError("Zdjęcie tła nie znajduje się w galerii.")
        if not isinstance(photos, list) or any(not isinstance(photo, str) or photo not in available for photo in photos):
            raise ValueError("Kategoria zawiera nieprawidłowe zdjęcia.")
        identifiers.add(identifier)
        categories.append({
            "id": identifier,
            "name": name.strip(),
            "cover": cover,
            "layout": layout,
            "photos": list(dict.fromkeys(photos)),
        })
    return categories

def safe_name(value, ignore=None):
    suffix = Path(value).suffix.lower()
    if suffix not in ALLOWED: return None
    stem = Path(value).stem.lower()
    stem = re.sub(r"[^a-z0-9]+", "-", stem.encode("ascii", "ignore").decode()).strip("-")[:70] or "photo"
    candidate, number = stem + suffix, 2
    while candidate != ignore and (PHOTOS / candidate).exists():
        candidate = f"{stem}-{number}{suffix}"; number += 1
    return candidate

def photo_list():
    images = []
    for name in reconcile_order():
        item = PHOTOS / name
        if not item.is_file():
            continue
        stat = item.stat(); key = base64.urlsafe_b64encode(item.name.encode()).decode().rstrip("=")
        thumbnail = ROOT / "dist" / "gallery" / "thumbs" / f"{key}-480.webp"
        images.append({"name": item.name, "size": stat.st_size, "modified": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(), "url": "/api/photo/" + item.name, "thumbnail": f"/preview/dist/gallery/thumbs/{thumbnail.name}" if thumbnail.is_file() else "/api/photo/" + item.name})
    return images

def build_gallery():
    executable = "npm.cmd" if os.name == "nt" else "npm"
    result = subprocess.run([executable, "run", "build:gallery"], cwd=ROOT, capture_output=True, text=True)
    if result.returncode: raise RuntimeError(result.stderr or result.stdout or "Nie udało się odświeżyć galerii.")

class Handler(BaseHTTPRequestHandler):
    server_version = "GalleryManager/1.0"
    def log_message(self, *_): pass
    def reply(self, data, status=200):
        content = json.dumps(data, ensure_ascii=False).encode(); self.send_response(status); self.send_header("Content-Type", "application/json; charset=utf-8"); self.send_header("Content-Length", len(content)); self.end_headers(); self.wfile.write(content)
    def body(self):
        length = int(self.headers.get("Content-Length", 0))
        if length > MAX_REQUEST: raise ValueError("Przesłane pliki są zbyt duże.")
        return json.loads(self.rfile.read(length))
    def upload_items(self):
        length = int(self.headers.get("Content-Length", 0))
        if length > MAX_REQUEST: raise ValueError("Przesłane pliki są zbyt duże.")
        content_type = self.headers.get("Content-Type", "")
        payload = self.rfile.read(length)
        if content_type.startswith("multipart/form-data"):
            message = BytesParser(policy=email_policy).parsebytes(
                f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode() + payload
            )
            if not message.is_multipart(): raise ValueError("Nieprawidłowe dane przesłanych plików.")
            for part in message.iter_parts():
                name = part.get_filename()
                if part.get_content_disposition() == "form-data" and name:
                    yield name, part.get_payload(decode=True) or b""
            return
        for item in json.loads(payload).get("files", []):
            yield item.get("name", ""), base64.b64decode(item.get("data", ""), validate=True)
    def static(self, root, relative, fallback=None):
        relative = unquote(relative).lstrip("/") or (fallback or "")
        target = (root / relative).resolve()
        if root.resolve() not in target.parents and target != root.resolve(): return self.send_error(403)
        if not target.is_file(): return self.send_error(404)
        data = target.read_bytes(); self.send_response(200); self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream"); self.send_header("Content-Length", len(data)); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            try: return self.reply({"photos": photo_list(), "categories": load_categories()})
            except ValueError as error: return self.reply({"error": str(error)}, 500)
        if path.startswith("/api/photo/"):
            name = Path(unquote(path[len("/api/photo/"):])).name
            return self.static(PHOTOS, name)
        if path.startswith("/preview"):
            return self.static(ROOT, path[len("/preview/"):], "index.html")
        if path == "/" or path == "/index.html": return self.static(ROOT / "manager_python", "index.html")
        if path.startswith("/assets/"): return self.static(ROOT / "manager_python", path[1:])
        if path == "/categories.json" or path.startswith("/dist/") or path.startswith("/fotografia/") or path.startswith("/photos/") or path == "/404.html":
            return self.static(ROOT, path.lstrip("/"), "index.html")
        self.send_error(404)
    def do_POST(self):
        if self.path == "/api/shutdown":
            self.reply({"ok": True}); threading.Timer(.3, self.server.shutdown).start(); return
        if self.path == "/api/photo/order":
            try:
                request = self.body()
                name = str(request.get("name", "")).strip()
                direction = request.get("direction")
                if direction not in ("up", "down"): raise ValueError("Nieprawidłowy kierunek przesunięcia.")
                order = reconcile_order()
                index = order.index(name) if name in order else -1
                if index < 0: raise ValueError("Nie znaleziono zdjęcia.")
                target = index - 1 if direction == "up" else index + 1
                if target < 0 or target >= len(order): return self.reply({"name": name, "changed": False})
                order[index], order[target] = order[target], order[index]
                save_order(order)
                build_gallery()
                self.reply({"name": name, "changed": True})
            except (ValueError, json.JSONDecodeError, RuntimeError) as error:
                self.reply({"error": str(error)}, 400)
            return
        if self.path != "/api/upload": return self.send_error(404)
        try:
            added, rejected = [], []
            for original_name, raw in self.upload_items():
                name = safe_name(original_name)
                if not name: rejected.append(original_name or "nieznany plik"); continue
                (PHOTOS / name).write_bytes(raw); added.append(name)
            if added:
                append_to_order(added)
                build_gallery()
            self.reply({"added": added, "rejected": rejected}, 201 if added else 400)
        except (ValueError, KeyError, base64.binascii.Error, RuntimeError) as error: self.reply({"error": str(error)}, 400)
    def do_PUT(self):
        if self.path != "/api/categories": return self.send_error(404)
        try:
            request = self.body()
            if not isinstance(request, dict): raise ValueError("Dane żądania są nieprawidłowe.")
            categories = validate_categories(request.get("categories"))
            save_categories(categories)
            self.reply({"categories": categories})
        except (ValueError, json.JSONDecodeError, OSError) as error:
            self.reply({"error": str(error)}, 400)
    def do_PATCH(self):
        if not self.path.startswith("/api/photo/"): return self.send_error(404)
        name = Path(unquote(self.path[len("/api/photo/"):])).name; source = PHOTOS / name
        if not source.is_file(): return self.send_error(404)
        try:
            requested = self.body().get("name", "").strip()
            if not requested: raise ValueError("Podaj nową nazwę zdjęcia.")
            renamed = safe_name(requested + source.suffix, ignore=name)
            if not renamed: raise ValueError("Nieprawidłowa nazwa pliku.")
            if renamed == name: return self.reply({"name": name})
            source.rename(PHOTOS / renamed)
            replace_in_order(name, renamed)
            categories = load_categories()
            for category in categories:
                if category.get("cover") == name:
                    category["cover"] = renamed
                category["photos"] = [renamed if photo == name else photo for photo in category.get("photos", [])]
            save_categories(categories)
            build_gallery()
            self.reply({"name": renamed})
        except (ValueError, json.JSONDecodeError, RuntimeError, OSError) as error:
            self.reply({"error": str(error)}, 400)
    def do_DELETE(self):
        if not self.path.startswith("/api/photo/"): return self.send_error(404)
        name = Path(unquote(self.path[len("/api/photo/"):])).name; source = PHOTOS / name
        if not source.is_file(): return self.send_error(404)
        shutil.move(str(source), str(TRASH / f"{int(datetime.now().timestamp())}-{name}"))
        remove_from_order(name)
        categories = load_categories()
        for category in categories:
            if category.get("cover") == name:
                category["cover"] = ""
            category["photos"] = [photo for photo in category.get("photos", []) if photo != name]
        save_categories(categories)
        build_gallery()
        self.send_response(204); self.end_headers()

if __name__ == "__main__":
    try:
        setup(); server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        port = server.server_address[1]
        url = "http://127.0.0.1:{0}".format(port)
        print("Panel: {0}  (zamknij kartę panelu, aby zatrzymać serwer)".format(url))
        webbrowser.open(url)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
        finally: server.server_close()
    except OSError as error:
        print("Nie można uruchomić panelu:", error)
        raise SystemExit(1)
