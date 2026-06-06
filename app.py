from flask import Flask, request, jsonify, send_from_directory, render_template
import json, os, uuid
from datetime import datetime
import heapq
from collections import defaultdict, deque
import re
import socket

app = Flask(__name__)

# ====================== CORS ======================
@app.after_request
def add_cors(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return response

@app.route("/", defaults={"path": ""}, methods=["OPTIONS"])
@app.route("/<path:path>", methods=["OPTIONS"])
def preflight(path=""):
    return jsonify({}), 200

# ====================== DATA LOADING ======================
def load_data(file):
    if os.path.exists(file):
        with open(file) as f:
            return json.load(f)
    return {}

def save_data(file, data):
    with open(file, "w") as f:
        json.dump(data, f, indent=4)


def get_user_password(user_obj, fallback_id):
    return user_obj.get("password") or fallback_id


def is_valid_password(pwd):
    if not isinstance(pwd, str):
        return False
    if len(pwd) > 12:
        return False
    if not re.search(r"[A-Z]", pwd):
        return False
    if not re.search(r"[^A-Za-z0-9]", pwd):
        return False
    return True

teachers    = load_data("teachers.json")
students    = load_data("students.json")
assignments = load_data("assignments.json")

BASE_DIR   = os.path.dirname(os.path.abspath(__file__))
ASSIGN_DIR = os.path.join(BASE_DIR, "uploads", "assignments")
SUBMIT_DIR = os.path.join(BASE_DIR, "uploads", "submissions")
PROFILE_DIR = os.path.join(BASE_DIR, "uploads", "profiles")
TIMETABLE_DIR = os.path.join(BASE_DIR, "uploads", "timetables")
os.makedirs(ASSIGN_DIR, exist_ok=True)
os.makedirs(SUBMIT_DIR, exist_ok=True)
os.makedirs(PROFILE_DIR, exist_ok=True)
os.makedirs(TIMETABLE_DIR, exist_ok=True)

# ====================== ADVANCED DSA STRUCTURES ======================

# 1. Priority Queue (Max-Heap) for Doubts
doubt_pq = defaultdict(list)

# 2. Trie for Global Search
class TrieNode:
    def __init__(self):
        self.children = {}
        self.results = []

class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word, data):
        node = self.root
        for char in word.lower():
            if char not in node.children:
                node.children[char] = TrieNode()
            node = node.children[char]
        node.results.append(data)

    def search_prefix(self, prefix):
        node = self.root
        for char in prefix.lower():
            if char not in node.children:
                return []
            node = node.children[char]
        results = []
        self._collect(node, results)
        return results

    def _collect(self, node, results):
        results.extend(node.results)
        for child in node.children.values():
            self._collect(child, results)

global_trie = Trie()

# 3. Efficient Chat using Deque
chat_history = defaultdict(lambda: deque(maxlen=100))

# ====================== REBUILD TRIE ======================
def rebuild_trie():
    global_trie.__init__()
    for tid, t in teachers.items():
        global_trie.insert(t["name"], {"type": "teacher", "id": tid, "name": t["name"], "subject": t.get("subject")})
        global_trie.insert(t.get("subject", ""), {"type": "subject", "teacher_id": tid})
    
    for aid, a in assignments.items():
        global_trie.insert(a["title"], {"type": "assignment", "id": aid, "title": a["title"]})

rebuild_trie()

# ====================== ROUTES ======================

@app.route("/", methods=["GET"])
def home_page():
    return render_template("index.html")

@app.route("/dashboard.html", methods=["GET"])
def dashboard_page():
    return render_template("dashboard.html")

@app.route("/index.html", methods=["GET"])
def login_page():
    return render_template("index.html")

@app.route("/login", methods=["POST"])
def login():
    data = request.json or {}
    role = (data.get("role") or "").strip().lower()
    uid = (data.get("id") or "").strip()
    password = data.get("password") or ""

    if role not in {"student", "teacher"}:
        return jsonify({"status": "invalid_role"}), 400
    if not uid or not password:
        return jsonify({"status": "missing_credentials"}), 400

    if role == "student":
        if uid in teachers and uid not in students:
            return jsonify({"status": "role_mismatch", "message": "This ID belongs to a teacher account."}), 400
        if uid not in students:
            return jsonify({"status": "user_not_found"}), 404

        s = students[uid]
        if get_user_password(s, uid) != password:
            return jsonify({"status": "wrong_password"}), 401

        return jsonify({
            "status": "success",
            "name": s.get("name", uid),
            "photo": s.get("photo", "")
        })

    if uid in students and uid not in teachers:
        return jsonify({"status": "role_mismatch", "message": "This ID belongs to a student account."}), 400
    if uid not in teachers:
        return jsonify({"status": "user_not_found"}), 404

    t = teachers[uid]
    if get_user_password(t, uid) != password:
        return jsonify({"status": "wrong_password"}), 401

    return jsonify({
        "status": "success",
        "name": t.get("name", uid),
        "subject": t.get("subject", ""),
        "photo": t.get("photo", "")
    })


def _get_user_bucket(role):
    if role == "student":
        return students, "students.json"
    if role == "teacher":
        return teachers, "teachers.json"
    return None, None


@app.route("/profile/<role>/<uid>", methods=["GET"])
def get_profile(role, uid):
    bucket, _ = _get_user_bucket(role)
    if bucket is None or uid not in bucket:
        return jsonify({"status": "not_found"}), 404

    user = bucket[uid]
    payload = {
        "status": "success",
        "id": uid,
        "role": role,
        "name": user.get("name", ""),
        "photo": user.get("photo", "")
    }
    if role == "student":
        payload["course"] = user.get("course", "")
        payload["semester"] = user.get("semester", "")
        payload["section"] = user.get("section", "")
    if role == "teacher":
        payload["subject"] = user.get("subject", "")
    return jsonify(payload)


@app.route("/profile/update", methods=["POST"])
def update_profile():
    data = request.json or {}
    role = data.get("role")
    uid = data.get("id")
    bucket, file_name = _get_user_bucket(role)

    if bucket is None or uid not in bucket:
        return jsonify({"status": "not_found"}), 404

    name = (data.get("name") or "").strip()
    if not name:
        return jsonify({"status": "missing_name"}), 400

    bucket[uid]["name"] = name

    if role == "student":
        bucket[uid]["course"] = (data.get("course") or "").strip()
        bucket[uid]["semester"] = (data.get("semester") or "").strip()
        bucket[uid]["section"] = (data.get("section") or "").strip()

    if role == "teacher":
        subject = (data.get("subject") or "").strip()
        bucket[uid]["subject"] = subject

    save_data(file_name, bucket)
    rebuild_trie()
    return jsonify({"status": "success", "name": bucket[uid].get("name", "")})


@app.route("/profile/photo", methods=["POST"])
def upload_profile_photo():
    role = request.form.get("role")
    uid = request.form.get("id")
    file = request.files.get("file")
    bucket, file_name = _get_user_bucket(role)

    if bucket is None or uid not in bucket:
        return jsonify({"status": "not_found"}), 404
    if not file:
        return jsonify({"status": "missing_file"}), 400

    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        return jsonify({"status": "invalid_type"}), 400

    fname = f"{role}_{uid}_{uuid.uuid4().hex[:8]}{ext}"
    file.save(os.path.join(PROFILE_DIR, fname))
    bucket[uid]["photo"] = f"/uploads/profiles/{fname}"
    save_data(file_name, bucket)
    return jsonify({"status": "success", "photo": bucket[uid]["photo"]})


@app.route("/uploads/profiles/<filename>", methods=["GET"])
def get_profile_photo(filename):
    return send_from_directory(PROFILE_DIR, filename)

# Register routes (same as before)
@app.route("/register/student", methods=["POST"])
def register_student():
    data = request.json
    sid = data["id"]
    if sid in students: return jsonify({"status": "exists"})
    students[sid] = {
        "name": data["name"],
        "photo": "",
        "password": sid,
        "course": (data.get("course") or "").strip(),
        "semester": (data.get("semester") or "").strip(),
        "section": (data.get("section") or "").strip()
    }
    save_data("students.json", students)
    rebuild_trie()
    return jsonify({"status": "success"})

@app.route("/register/teacher", methods=["POST"])
def register_teacher():
    data = request.json
    tid = data["id"]
    if tid in teachers: return jsonify({"status": "exists"})
    teachers[tid] = {
        "name": data["name"],
        "subject": data["subject"],
        "timetable": {},
        "timetable_photo": "",
        "availability": [],
        "doubts": {},
        "messages": {},
        "photo": "",
        "password": tid
    }
    save_data("teachers.json", teachers)
    rebuild_trie()
    return jsonify({"status": "success"})


@app.route("/change_password", methods=["POST"])
def change_password():
    data = request.json or {}
    role = data.get("role")
    uid = data.get("id")
    old_password = data.get("old_password", "")
    new_password = data.get("new_password", "")

    bucket, file_name = _get_user_bucket(role)
    if bucket is None or uid not in bucket:
        return jsonify({"status": "not_found"}), 404

    user = bucket[uid]
    if get_user_password(user, uid) != old_password:
        return jsonify({"status": "wrong_old_password"}), 400

    if not is_valid_password(new_password):
        return jsonify({
            "status": "invalid_password",
            "message": "Password must be max 12 chars with at least 1 uppercase and 1 special character."
        }), 400

    user["password"] = new_password
    save_data(file_name, bucket)
    return jsonify({"status": "success"})

@app.route("/teachers", methods=["GET"])
def get_teachers():
    return jsonify(teachers)

# ====================== MANUAL TIMETABLE (No Auto Generation) ======================
@app.route("/update_timetable", methods=["POST"])
def update_timetable():
    data = request.json
    tid = data["teacher"]
    if tid not in teachers:
        return jsonify({"status": "not_found"})
    teachers[tid]["timetable"] = data["timetable"]
    save_data("teachers.json", teachers)
    return jsonify({"status": "success"})


@app.route("/upload_timetable_photo", methods=["POST"])
def upload_timetable_photo():
    tid = request.form.get("teacher")
    file = request.files.get("file")

    if not tid or tid not in teachers:
        return jsonify({"status": "not_found"}), 404
    if not file:
        return jsonify({"status": "missing_file"}), 400

    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        return jsonify({"status": "invalid_type"}), 400

    fname = f"tt_{tid}_{uuid.uuid4().hex[:8]}{ext}"
    file.save(os.path.join(TIMETABLE_DIR, fname))
    teachers[tid]["timetable_photo"] = f"/uploads/timetables/{fname}"
    save_data("teachers.json", teachers)
    return jsonify({"status": "success", "photo": teachers[tid]["timetable_photo"]})


@app.route("/uploads/timetables/<filename>", methods=["GET"])
def get_timetable_photo(filename):
    return send_from_directory(TIMETABLE_DIR, filename)


@app.route("/availability/<tid>", methods=["GET"])
def get_availability(tid):
    if tid not in teachers:
        return jsonify({"status": "not_found"}), 404
    slots = teachers[tid].get("availability", [])
    return jsonify({"status": "success", "slots": slots})


@app.route("/availability/add", methods=["POST"])
def add_availability():
    data = request.json or {}
    tid = data.get("teacher")
    date = (data.get("date") or "").strip()
    time = (data.get("time") or "").strip()
    place = (data.get("place") or "").strip()

    if tid not in teachers:
        return jsonify({"status": "not_found"}), 404
    if not date or not time or not place:
        return jsonify({"status": "missing_data"}), 400

    teachers[tid].setdefault("availability", [])
    exists = any(s.get("date") == date and s.get("time") == time for s in teachers[tid]["availability"])
    if exists:
        return jsonify({"status": "exists"}), 400

    slot = {
        "id": uuid.uuid4().hex[:8],
        "date": date,
        "time": time,
        "place": place,
        "booked_by": None,
        "booked_at": None
    }
    teachers[tid]["availability"].append(slot)
    teachers[tid]["availability"].sort(key=lambda s: (s.get("date", ""), s.get("time", "")))
    save_data("teachers.json", teachers)
    return jsonify({"status": "success", "slot": slot})


@app.route("/availability/delete", methods=["POST"])
def delete_availability():
    data = request.json or {}
    tid = data.get("teacher")
    slot_id = data.get("slot_id")

    if tid not in teachers:
        return jsonify({"status": "not_found"}), 404

    slots = teachers[tid].get("availability", [])
    new_slots = [s for s in slots if s.get("id") != slot_id]
    if len(new_slots) == len(slots):
        return jsonify({"status": "not_found"}), 404

    teachers[tid]["availability"] = new_slots
    save_data("teachers.json", teachers)
    return jsonify({"status": "success"})


@app.route("/availability/book", methods=["POST"])
def book_availability():
    data = request.json or {}
    tid = data.get("teacher")
    sid = data.get("student")
    slot_id = data.get("slot_id")

    if tid not in teachers or sid not in students:
        return jsonify({"status": "not_found"}), 404

    slots = teachers[tid].get("availability", [])
    target = next((s for s in slots if s.get("id") == slot_id), None)
    if not target:
        return jsonify({"status": "slot_not_found"}), 404
    if target.get("booked_by"):
        return jsonify({"status": "already_booked"}), 400

    target["booked_by"] = sid
    target["booked_at"] = datetime.now().strftime("%d %b %Y, %H:%M")
    save_data("teachers.json", teachers)
    return jsonify({"status": "success"})

# ====================== DOUBTS WITH PRIORITY QUEUE ======================
@app.route("/ask_doubt", methods=["POST"])
def ask_doubt():
    data = request.json
    tid = data["teacher"]
    sid = data["student"]
    question = data["question"].strip()

    if tid not in teachers:
        return jsonify({"status": "teacher_not_found"})

    priority = len(question) * 5 + 50

    doubt_data = {
        "student": sid,
        "question": question,
        "answer": None,
        "asked_at": datetime.now().strftime("%d %b, %H:%M")
    }

    teachers[tid].setdefault("doubts", {})
    teachers[tid]["doubts"].setdefault(sid, []).append(doubt_data)

    doubt_index = len(teachers[tid]["doubts"][sid]) - 1
    heapq.heappush(doubt_pq[tid], (-priority, doubt_index, sid))

    save_data("teachers.json", teachers)
    return jsonify({"status": "sent"})

@app.route("/get_doubts/<tid>", methods=["GET"])
def get_doubts(tid):
    return jsonify(teachers.get(tid, {}).get("doubts", {}))

@app.route("/answer", methods=["POST"])
def answer():
    data = request.json
    tid = data["teacher"]
    sid = data["student"]
    index = int(data["index"])
    answer_text = data["answer"]

    if tid in teachers and sid in teachers[tid].get("doubts", {}):
        doubts_list = teachers[tid]["doubts"][sid]
        if index < len(doubts_list):
            doubts_list[index]["answer"] = answer_text
            save_data("teachers.json", teachers)
            return jsonify({"status": "done"})
    return jsonify({"status": "not_found"})

# ====================== MESSAGES WITH DEQUE ======================
@app.route("/send_message", methods=["POST"])
def send_message():
    data = request.json
    tid = data["teacher"]
    sid = data["student"]
    role = data["from_role"]
    text = data["text"].strip()

    if not text or tid not in teachers:
        return jsonify({"status": "error"})

    room = f"{tid}_{sid}"
    msg = {"from": role, "text": text, "time": datetime.now().strftime("%d %b, %H:%M")}

    chat_history[room].append(msg)

    teachers[tid].setdefault("messages", {})
    teachers[tid]["messages"].setdefault(sid, []).append(msg)
    if len(teachers[tid]["messages"][sid]) > 30:
        teachers[tid]["messages"][sid] = teachers[tid]["messages"][sid][-30:]

    save_data("teachers.json", teachers)
    return jsonify({"status": "sent"})

@app.route("/get_messages/<tid>/<sid>", methods=["GET"])
def get_messages(tid, sid):
    room = f"{tid}_{sid}"
    return jsonify(list(chat_history[room]))

# ====================== GLOBAL SEARCH ======================
@app.route("/search", methods=["GET"])
def global_search():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    return jsonify(global_trie.search_prefix(q)[:20])

# ====================== ASSIGNMENTS (unchanged) ======================
@app.route("/upload_assignment", methods=["POST"])
def upload_assignment():
    teacher = request.form.get("teacher")
    title = request.form.get("title")
    file = request.files.get("file")
    if not teacher or not title or not file:
        return jsonify({"status": "missing_data"})

    aid = str(uuid.uuid4())[:8]
    filename = aid + ".pdf"
    file.save(os.path.join(ASSIGN_DIR, filename))

    assignments[aid] = {
        "title": title,
        "teacher": teacher,
        "filename": filename,
        "uploaded_at": datetime.now().strftime("%d %b %Y, %H:%M"),
        "submissions": {}
    }
    save_data("assignments.json", assignments)
    rebuild_trie()
    return jsonify({"status": "success", "assignment_id": aid})

# ... (keep all your original assignment routes: download, submit, grade, student_grades)

@app.route("/assignments", methods=["GET"])
def get_assignments():
    return jsonify(assignments)

@app.route("/download_assignment/<aid>", methods=["GET"])
def download_assignment(aid):
    if aid not in assignments: return jsonify({"status": "not_found"}), 404
    a = assignments[aid]
    safe_name = a["title"].replace(" ", "_") + ".pdf"
    return send_from_directory(ASSIGN_DIR, a["filename"], as_attachment=True, download_name=safe_name)

@app.route("/submit_assignment", methods=["POST"])
def submit_assignment():
    aid = request.form.get("assignment_id")
    sid = request.form.get("student")
    file = request.files.get("file")
    if not aid or not sid or not file or aid not in assignments:
        return jsonify({"status": "missing_data"})

    filename = f"{aid}_{sid}.pdf"
    file.save(os.path.join(SUBMIT_DIR, filename))

    assignments[aid]["submissions"][sid] = {
        "filename": filename,
        "submitted_at": datetime.now().strftime("%d %b %Y, %H:%M"),
        "grade": None,
        "feedback": ""
    }
    save_data("assignments.json", assignments)
    return jsonify({"status": "success"})

@app.route("/download_submission/<aid>/<sid>", methods=["GET"])
def download_submission(aid, sid):
    if aid not in assignments: return jsonify({"status": "not_found"}), 404
    sub = assignments[aid]["submissions"].get(sid)
    if not sub: return jsonify({"status": "not_found"}), 404
    safe_name = f"{sid}_solution.pdf"
    return send_from_directory(SUBMIT_DIR, sub["filename"], as_attachment=True, download_name=safe_name)

@app.route("/grade_submission", methods=["POST"])
def grade_submission():
    data = request.json
    aid = data["assignment_id"]
    sid = data["student"]
    grade = data["grade"]
    feedback = data.get("feedback", "")

    if aid not in assignments or sid not in assignments[aid]["submissions"]:
        return jsonify({"status": "not_found"})

    assignments[aid]["submissions"][sid]["grade"] = grade
    assignments[aid]["submissions"][sid]["feedback"] = feedback
    save_data("assignments.json", assignments)
    return jsonify({"status": "success"})

@app.route("/student_grades/<sid>", methods=["GET"])
def student_grades(sid):
    result = []
    for aid, a in assignments.items():
        if sid in a["submissions"]:
            sub = a["submissions"][sid]
            result.append({
                "title": a["title"],
                "teacher": a["teacher"],
                "grade": sub["grade"],
                "feedback": sub["feedback"]
            })
    return jsonify(result)

# ====================== RUN ======================
def _find_open_port(start_port=5000, max_tries=20):
    for p in range(start_port, start_port + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return start_port


if __name__ == "__main__":
    print("✅ Campus Connect Server Running (Manual Timetable Mode)")
    print("   • Priority Queue for Doubts")
    print("   • Trie Global Search")
    print("   • Deque Chat History")
    port = _find_open_port(5000, 30)
    if port != 5000:
        print(f"⚠️ Port 5000 busy, starting on port {port}")
    app.run(host="127.0.0.1", port=port, debug=False, use_reloader=False)