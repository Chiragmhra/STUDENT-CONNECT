let API = "http://127.0.0.1:5000";

function resolveAPIBase() {
    const port = window.location.port;
    if (port === "5000" || port === "5001") {
        API = window.location.origin;
        localStorage.setItem("backend_api", API);
        return Promise.resolve();
    }

    const saved = localStorage.getItem("backend_api");
    const candidates = [saved, "http://127.0.0.1:5000", "http://127.0.0.1:5001"].filter(Boolean);
    const unique = [...new Set(candidates)];

    const tryCandidate = (idx) => {
        if (idx >= unique.length) {
            API = "http://127.0.0.1:5000";
            return Promise.resolve();
        }
        return fetch(unique[idx] + "/teachers")
            .then(r => {
                if (r.ok) {
                    API = unique[idx];
                    localStorage.setItem("backend_api", API);
                    return;
                }
                return tryCandidate(idx + 1);
            })
            .catch(() => tryCandidate(idx + 1));
    };

    return tryCandidate(0);
}

let currentUser = null;
let currentRole = null;
let currentName = null;
let currentPhoto = "";
let currentSubject = "";
let currentCourse = "";
let currentSemester = "";
let currentSection = "";
let progressChart = null;
let appointmentState = {
    teacherId: null,
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    selectedDate: ""
};

const DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'><rect width='120' height='120' fill='%23d8e2ef'/><circle cx='60' cy='44' r='24' fill='%23ffffff'/><rect x='24' y='76' width='72' height='34' rx='17' fill='%23ffffff'/></svg>";

function toDateKey(year, month, day) {
    const mm = String(month + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    return `${year}-${mm}-${dd}`;
}

function monthLabel(year, month) {
    return new Date(year, month, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

function photoUrl(path) {
    if (!path) return DEFAULT_AVATAR;
    if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) return path;
    return API + path;
}

function applyProfileToHeader() {
    const welcome = document.getElementById("welcome");
    if (welcome) {
        const displayName = currentName || currentUser || "User";
        welcome.textContent = `Welcome, ${displayName}${currentRole ? ` (${currentRole})` : ""}`;
    }

    const sidebarName = document.getElementById("sidebar-name");
    if (sidebarName) {
        sidebarName.textContent = currentName || currentUser || "User";
    }

    const sidebarPhoto = document.getElementById("sidebar-photo");
    if (sidebarPhoto) {
        sidebarPhoto.src = photoUrl(currentPhoto);
    }
}

function refreshProfile() {
    return fetch(`${API}/profile/${currentRole}/${currentUser}`)
        .then(r => r.ok ? r.json() : Promise.reject(new Error("profile_not_found")))
        .then(p => {
            currentName = p.name || currentUser;
            currentPhoto = p.photo || "";
            currentSubject = p.subject || "";
            currentCourse = p.course || "";
            currentSemester = p.semester || "";
            currentSection = p.section || "";
            localStorage.setItem("name", currentName);
            localStorage.setItem("photo", currentPhoto);
            applyProfileToHeader();
        })
        .catch(() => {
            currentPhoto = localStorage.getItem("photo") || "";
            applyProfileToHeader();
        });
}

function loadHome() {
    if (currentRole === "student") loadStudentDashboard();
    else loadTeacherDashboard();
}

function showToast(message, type = "success") {
    const toast = document.createElement("div");
    toast.style.cssText = `
        position: fixed; bottom: 25px; right: 25px; padding: 14px 22px;
        border-radius: 10px; color: white; font-weight: 600; z-index: 10000;
        box-shadow: 0 6px 16px rgba(0,0,0,0.25); transition: opacity 0.4s;
    `;
    toast.style.backgroundColor = type === "success" ? "#27ae60" : "#e74c3c";
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 600);
    }, 2800);
}

// ====================== INITIALIZATION ======================
window.addEventListener("DOMContentLoaded", () => {
    const isDashboardPage = !!document.getElementById("content") && !!document.getElementById("welcome");
    if (!isDashboardPage) return;

    currentUser = localStorage.getItem("user");
    currentRole = localStorage.getItem("role");
    currentName = localStorage.getItem("name");
    currentPhoto = localStorage.getItem("photo") || "";
    applyProfileToHeader();

    if (!currentUser || !currentRole) {
        window.location.href = "index.html";
        return;
    }

    resolveAPIBase().finally(() => {
        refreshProfile().finally(loadHome);
    });
});

// ====================== STUDENT DASHBOARD ======================
function loadStudentDashboard() {
    const content = document.getElementById("content");
    content.innerHTML = `
        <h3>📊 My Dashboard</h3>
        <div id="profile-section"></div>
        <div id="teachers-section"></div>
        <div id="assignments-section" style="margin-top: 40px;"></div>
        <div id="progress-section" style="margin-top: 40px;"></div>
    `;

    renderProfileSection("profile-section");
    loadTeachersForStudent();
    loadStudentAssignments();
    loadStudentProgress();
}

// ====================== TEACHER DASHBOARD ======================
function loadTeacherDashboard() {
    const content = document.getElementById("content");
    content.innerHTML = `
        <div id="profile-section"></div>
        <div class="section">
            <h3>My Timetable & Appointments
                <button onclick="pickTimetablePhoto()" class="btn-save">📷 Upload Timetable Photo</button>
            </h3>
            <div id="timetable-area"></div>
        </div>
        <div class="section" id="doubts-section"></div>
        <div class="section" id="teacher-assignments-section"></div>
    `;

    renderProfileSection("profile-section");
    loadTeacherTimetable();
    loadDoubts();
    loadTeacherAssignments();
}

function renderProfileSection(targetId) {
    const host = document.getElementById(targetId);
    if (!host) return;

    const studentFields = currentRole === "student"
        ? `
            <label>Course</label>
            <input type="text" id="profile-course" value="${currentCourse || ""}" placeholder="Course (e.g., B.Tech CSE)">
            <label>Semester</label>
            <input type="text" id="profile-semester" value="${currentSemester || ""}" placeholder="Semester (e.g., 4)">
            <label>Section</label>
            <input type="text" id="profile-section" value="${currentSection || ""}" placeholder="Section (e.g., A)">
        `
        : "";

    const subjectField = currentRole === "teacher"
        ? `<label>Subject</label><input type="text" id="profile-subject" value="${currentSubject || ""}" placeholder="Subject">`
        : "";

    host.innerHTML = `
        <div class="section">
            <h3>👤 My Profile</h3>
            <div class="profile-panel">
                <div class="profile-photo-wrap">
                    <img id="profile-photo" class="profile-photo" src="${photoUrl(currentPhoto)}" alt="Profile Photo">
                    <div style="margin-top:10px;">
                        <button class="action-btn" onclick="pickProfilePhoto()">Upload Photo</button>
                    </div>
                </div>
                <div class="profile-form">
                    <label>Full Name</label>
                    <input type="text" id="profile-name" value="${currentName || ""}" placeholder="Full name">
                    ${studentFields}
                    ${subjectField}
                    <button class="btn-save" onclick="saveProfileInfo()">Save Profile</button>
                </div>
            </div>
        </div>
    `;
}

function loadProfileEditor() {
    const content = document.getElementById("content");
    if (currentRole === "student") {
        content.innerHTML = `
            <div id="profile-editor-root"></div>
            <div id="progress-section" style="margin-top: 24px;"></div>
        `;
        renderProfileSection("profile-editor-root");
        loadStudentProgress();
        return;
    }

    content.innerHTML = `<div id="profile-editor-root"></div>`;
    renderProfileSection("profile-editor-root");
}

function pickProfilePhoto() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".png,.jpg,.jpeg,.webp";
    input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;

        const fd = new FormData();
        fd.append("role", currentRole);
        fd.append("id", currentUser);
        fd.append("file", file);

        fetch(API + "/profile/photo", { method: "POST", body: fd })
            .then(r => r.json())
            .then(d => {
                if (d.status !== "success") {
                    showToast("Failed to upload photo", "error");
                    return;
                }
                currentPhoto = d.photo || "";
                localStorage.setItem("photo", currentPhoto);
                applyProfileToHeader();
                const profilePhoto = document.getElementById("profile-photo");
                if (profilePhoto) profilePhoto.src = photoUrl(currentPhoto);
                showToast("Profile photo updated");
            })
            .catch(() => showToast("Failed to upload photo", "error"));
    };
    input.click();
}

function saveProfileInfo() {
    const nameInput = document.getElementById("profile-name");
    if (!nameInput) return;

    const payload = {
        role: currentRole,
        id: currentUser,
        name: nameInput.value.trim()
    };

    if (!payload.name) {
        showToast("Name is required", "error");
        return;
    }

    if (currentRole === "teacher") {
        const subjectInput = document.getElementById("profile-subject");
        payload.subject = subjectInput ? subjectInput.value.trim() : "";
    } else {
        const courseInput = document.getElementById("profile-course");
        const semesterInput = document.getElementById("profile-semester");
        const sectionInput = document.getElementById("profile-section");
        payload.course = courseInput ? courseInput.value.trim() : "";
        payload.semester = semesterInput ? semesterInput.value.trim() : "";
        payload.section = sectionInput ? sectionInput.value.trim() : "";
    }

    fetch(API + "/profile/update", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload)
    })
    .then(r => r.json())
    .then(d => {
        if (d.status !== "success") {
            showToast("Failed to update profile", "error");
            return;
        }

        currentName = payload.name;
        if (typeof payload.subject !== "undefined") currentSubject = payload.subject;
        if (typeof payload.course !== "undefined") currentCourse = payload.course;
        if (typeof payload.semester !== "undefined") currentSemester = payload.semester;
        if (typeof payload.section !== "undefined") currentSection = payload.section;
        localStorage.setItem("name", currentName);
        applyProfileToHeader();
        showToast("Profile updated");
    })
    .catch(() => showToast("Failed to update profile", "error"));
}

function loadTeachers() {
    if (currentRole === "student") {
        const content = document.getElementById("content");
        content.innerHTML = `<div id="teachers-section"></div>`;
        loadTeachersForStudent();
        return;
    }

    const content = document.getElementById("content");
    content.innerHTML = `
        <div class="section">
            <h3>My Timetable & Appointments
                <button onclick="pickTimetablePhoto()" class="btn-save">📷 Upload Timetable Photo</button>
            </h3>
            <div id="timetable-area"></div>
        </div>
    `;
    loadTeacherTimetable();
}

// ====================== TIMETABLE (Manual Editing) ======================
function loadTeacherTimetable() {
    fetch(API + "/teachers")
        .then(r => r.json())
        .then(teachers => {
            const t = teachers[currentUser] || {};
            const slots = t.availability || [];
            const upcoming = slots
                .filter(s => !s.booked_by)
                .map(s => `
                    <div class="slot-item">
                        <div><strong>${s.date}</strong> • ${s.time}</div>
                        <div>${s.place}</div>
                        <button class="action-btn" onclick="deleteAvailabilitySlot('${s.id}')">Delete</button>
                    </div>
                `)
                .join("");

            const booked = slots
                .filter(s => !!s.booked_by)
                .map(s => `
                    <div class="slot-item booked">
                        <div><strong>${s.date}</strong> • ${s.time}</div>
                        <div>${s.place}</div>
                        <div>Booked by: <strong>${s.booked_by}</strong></div>
                    </div>
                `)
                .join("");

            const imageHtml = t.timetable_photo
                ? `<img class="timetable-photo" src="${photoUrl(t.timetable_photo)}" alt="Timetable">`
                : `<p class="empty-msg">No timetable photo uploaded yet.</p>`;

            document.getElementById("timetable-area").innerHTML = `
                <div class="section">
                    <h3>Timetable Photo</h3>
                    ${imageHtml}
                </div>
                <div class="section" style="margin-top:18px;">
                    <h3>Add Free Slot</h3>
                    <div class="slot-form">
                        <input type="date" id="slot-date">
                        <input type="time" id="slot-time">
                        <input type="text" id="slot-place" placeholder="Place to visit (e.g., Library)">
                        <button class="btn-save" onclick="addAvailabilitySlot()">Add Slot</button>
                    </div>
                </div>
                <div class="section" style="margin-top:18px;">
                    <h3>Open Slots</h3>
                    ${upcoming || `<p class="empty-msg">No open slots yet.</p>`}
                </div>
                <div class="section" style="margin-top:18px;">
                    <h3>Booked Appointments</h3>
                    ${booked || `<p class="empty-msg">No bookings yet.</p>`}
                </div>
            `;
        });
}

function buildTimetableHTML(timetable, editable) {
    const DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
    const PERIODS = ["P1","P2","P3","P4","P5","P6"];

    let header = PERIODS.map(p => `<th>${p}</th>`).join("");
    let rows = DAYS.map(day => {
        let cells = PERIODS.map(p => {
            const val = (timetable[day] && timetable[day][p]) ? timetable[day][p] : "";
            return editable 
                ? `<td><input type="text" id="tt-${day}-${p}" value="${val}" placeholder="—"></td>`
                : `<td>${val || '<span class="empty-cell">—</span>'}</td>`;
        }).join("");
        return `<tr><td class="day-label">${day}</td>${cells}</tr>`;
    }).join("");

    return `
        <div class="table-wrap">
            <table class="timetable">
                <thead><tr><th>Day</th>${header}</tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </div>`;
}

function saveTimetable() {
    const DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
    const PERIODS = ["P1","P2","P3","P4","P5","P6"];
    const timetable = {};

    DAYS.forEach(day => {
        timetable[day] = {};
        PERIODS.forEach(p => {
            const el = document.getElementById(`tt-${day}-${p}`);
            if (el) timetable[day][p] = el.value.trim();
        });
    });

    fetch(API + "/update_timetable", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: currentUser, timetable })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "success") showToast("Timetable saved successfully!");
        else showToast("Failed to save timetable", "error");
    });
}

function pickTimetablePhoto() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".png,.jpg,.jpeg,.webp";
    input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;

        const fd = new FormData();
        fd.append("teacher", currentUser);
        fd.append("file", file);

        fetch(API + "/upload_timetable_photo", { method: "POST", body: fd })
            .then(r => r.json())
            .then(d => {
                if (d.status === "success") {
                    showToast("Timetable photo uploaded successfully");
                    loadTeacherTimetable();
                } else {
                    showToast("Failed to upload timetable photo", "error");
                }
            })
            .catch(() => showToast("Failed to upload timetable photo", "error"));
    };
    input.click();
}

function addAvailabilitySlot() {
    const date = (document.getElementById("slot-date") || {}).value;
    const time = (document.getElementById("slot-time") || {}).value;
    const place = (document.getElementById("slot-place") || {}).value?.trim();

    if (!date || !time || !place) {
        showToast("Please fill date, time and place", "error");
        return;
    }

    fetch(API + "/availability/add", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: currentUser, date, time, place })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "success") {
            showToast("Free slot added");
            loadTeacherTimetable();
        } else if (d.status === "exists") {
            showToast("A slot already exists at this date/time", "error");
        } else {
            showToast("Failed to add slot", "error");
        }
    })
    .catch(() => showToast("Failed to add slot", "error"));
}

function deleteAvailabilitySlot(slotId) {
    fetch(API + "/availability/delete", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: currentUser, slot_id: slotId })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "success") {
            showToast("Slot removed");
            loadTeacherTimetable();
        } else {
            showToast("Failed to remove slot", "error");
        }
    })
    .catch(() => showToast("Failed to remove slot", "error"));
}

// ====================== TEACHERS FOR STUDENTS ======================
function loadTeachersForStudent() {
    fetch(API + "/teachers")
        .then(r => r.json())
        .then(teachers => {
            let html = `<h3>👨‍🏫 Teachers & Timetables</h3>`;
            for (let tid in teachers) {
                const t = teachers[tid];
                const timetableBlock = t.timetable_photo
                    ? `<img class="timetable-photo" src="${photoUrl(t.timetable_photo)}" alt="Timetable">`
                    : `<p class="empty-msg">Timetable image not uploaded yet.</p>`;
                html += `
                <div class="teacher-card">
                    <div class="teacher-info">
                        <div class="teacher-title">
                            <img class="teacher-avatar" src="${photoUrl(t.photo || "")}" alt="Teacher photo">
                            <div>
                            <strong>${t.name}</strong><br>
                            <small>${t.subject || '—'}</small>
                            </div>
                        </div>
                        <div>
                            <button onclick="toggleDoubtForm('${tid}')" class="action-btn">❓ Ask Doubt</button>
                            <button onclick="toggleChat('${tid}')" class="action-btn">💬 Message</button>
                            <button onclick="openAppointmentsForTeacher('${tid}')" class="action-btn">📅 Book Appointment</button>
                        </div>
                    </div>
                    ${timetableBlock}
                </div>`;
            }
            document.getElementById("teachers-section").innerHTML = html;
        });
}

function openAppointmentsForTeacher(tid) {
    fetch(API + `/teachers`)
        .then(r => r.json())
        .then(teachers => {
            const teacher = teachers[tid] || {};
            const content = document.getElementById("content");
            const now = new Date();
            appointmentState = {
                teacherId: tid,
                year: now.getFullYear(),
                month: now.getMonth(),
                selectedDate: ""
            };
            content.innerHTML = `
                <h3>📅 Appointments with ${teacher.name || tid}</h3>
                <div class="calendar-filter">
                    <button class="action-btn" onclick="changeAppointmentMonth('${tid}', -1)">◀</button>
                    <strong id="appointment-month-label"></strong>
                    <button class="action-btn" onclick="changeAppointmentMonth('${tid}', 1)">▶</button>
                </div>
                <div id="appointment-calendar" class="appointment-calendar"></div>
                <div id="appointment-selected-date" class="appointment-selected-date"></div>
                <div id="appointment-slots"></div>
                <button onclick="loadTeachers()" class="action-btn">← Back to Teachers</button>
            `;
            renderAppointmentSlots(tid);
        });
}

function renderAppointmentSlots(tid) {
    fetch(API + `/availability/${tid}`)
        .then(r => r.json())
        .then(res => {
            const slots = (res.slots || []).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
            if (appointmentState.teacherId !== tid) {
                const now = new Date();
                appointmentState = {
                    teacherId: tid,
                    year: now.getFullYear(),
                    month: now.getMonth(),
                    selectedDate: ""
                };
            }

            if (!appointmentState.selectedDate && slots.length) {
                appointmentState.selectedDate = slots[0].date;
                const parts = appointmentState.selectedDate.split("-");
                if (parts.length === 3) {
                    appointmentState.year = Number(parts[0]);
                    appointmentState.month = Number(parts[1]) - 1;
                }
            }

            const selectedDate = appointmentState.selectedDate;
            const visible = selectedDate ? slots.filter(s => s.date === selectedDate) : [];
            const host = document.getElementById("appointment-slots");
            const dateInfo = document.getElementById("appointment-selected-date");

            renderAppointmentCalendar(tid, slots);

            if (dateInfo) {
                dateInfo.textContent = selectedDate ? `Selected Date: ${selectedDate}` : "Select a date from calendar";
            }

            if (!visible.length) {
                host.innerHTML = `<p class="empty-msg">No slots available for selected date.</p>`;
                return;
            }

            host.innerHTML = visible.map(s => {
                const alreadyMine = s.booked_by === currentUser;
                const isBooked = !!s.booked_by;
                return `
                    <div class="slot-item ${isBooked ? "booked" : "open"}">
                        <div><strong>${s.date}</strong> • ${s.time}</div>
                        <div>Place: ${s.place}</div>
                        ${isBooked
                            ? `<div>${alreadyMine ? "Booked by you" : `Booked by ${s.booked_by}`}</div>`
                            : `<button class="btn-save" onclick="bookAppointment('${tid}', '${s.id}')">Book Slot</button>`}
                    </div>
                `;
            }).join("");
        });
}

function renderAppointmentCalendar(tid, slots) {
    const host = document.getElementById("appointment-calendar");
    const monthLabelEl = document.getElementById("appointment-month-label");
    if (!host || !monthLabelEl) return;

    const { year, month, selectedDate } = appointmentState;
    monthLabelEl.textContent = monthLabel(year, month);

    const slotsByDate = {};
    slots.forEach(s => {
        if (!slotsByDate[s.date]) {
            slotsByDate[s.date] = { open: 0, booked: 0 };
        }
        if (s.booked_by) slotsByDate[s.date].booked += 1;
        else slotsByDate[s.date].open += 1;
    });

    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    let html = `<div class="calendar-grid">${dayLabels.map(d => `<div class="calendar-head">${d}</div>`).join("")}`;

    for (let i = 0; i < firstDay; i += 1) {
        html += `<div class="calendar-cell empty"></div>`;
    }

    for (let day = 1; day <= totalDays; day += 1) {
        const key = toDateKey(year, month, day);
        const info = slotsByDate[key] || { open: 0, booked: 0 };
        const hasSlots = info.open + info.booked > 0;
        const selectedClass = key === selectedDate ? "selected" : "";
        const availabilityClass = info.open > 0 ? "has-open" : (hasSlots ? "has-booked" : "");
        const badge = hasSlots ? `<span class="calendar-badge">${info.open}/${info.open + info.booked}</span>` : "";

        html += `
            <button class="calendar-cell ${selectedClass} ${availabilityClass}" onclick="selectAppointmentDate('${tid}', '${key}')">
                <span class="calendar-day">${day}</span>
                ${badge}
            </button>
        `;
    }

    html += `</div>`;
    host.innerHTML = html;
}

function selectAppointmentDate(tid, dateStr) {
    appointmentState.selectedDate = dateStr;
    const parts = dateStr.split("-");
    if (parts.length === 3) {
        appointmentState.year = Number(parts[0]);
        appointmentState.month = Number(parts[1]) - 1;
    }
    renderAppointmentSlots(tid);
}

function changeAppointmentMonth(tid, delta) {
    let year = appointmentState.year;
    let month = appointmentState.month + delta;
    if (month < 0) {
        month = 11;
        year -= 1;
    } else if (month > 11) {
        month = 0;
        year += 1;
    }
    appointmentState.year = year;
    appointmentState.month = month;

    const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    if (!appointmentState.selectedDate || !appointmentState.selectedDate.startsWith(monthPrefix)) {
        appointmentState.selectedDate = "";
    }
    renderAppointmentSlots(tid);
}

function bookAppointment(tid, slotId) {
    fetch(API + "/availability/book", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: tid, student: currentUser, slot_id: slotId })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "success") {
            showToast("Appointment booked successfully");
            renderAppointmentSlots(tid);
        } else if (d.status === "already_booked") {
            showToast("This slot is already booked", "error");
            renderAppointmentSlots(tid);
        } else {
            showToast("Could not book slot", "error");
        }
    })
    .catch(() => showToast("Could not book slot", "error"));
}

// ====================== DOUBTS ======================
function toggleDoubtForm(tid) {
    const question = prompt("Type your doubt/question:");
    if (!question?.trim()) return;

    fetch(API + "/ask_doubt", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: tid, student: currentUser, question })
    })
    .then(r => r.json())
    .then(d => showToast(d.status === "sent" ? "Doubt submitted successfully!" : "Failed to send doubt", 
                         d.status === "sent" ? "success" : "error"));
}

function loadDoubts() {
    fetch(API + `/get_doubts/${currentUser}`)
        .then(r => r.json())
        .then(doubts => {
            const section = document.getElementById("doubts-section");
            if (!Object.keys(doubts).length) {
                section.innerHTML = `<h3>Student Doubts</h3><p class="empty-msg">No doubts received yet.</p>`;
                return;
            }
            let html = `<h3>Student Doubts</h3>`;
            for (let sid in doubts) {
                html += `<h4>From Student: ${sid}</h4>`;
                doubts[sid].forEach((q, i) => {
                    const answered = q.answer !== null;
                    html += `
                    <div class="card">
                        <p><strong>Q:</strong> ${q.question}</p>
                        ${answered ? `<p><strong>A:</strong> ${q.answer}</p>` : `
                            <textarea id="ans-${sid}-${i}" placeholder="Write your answer..."></textarea>
                            <button onclick="submitAnswer('${sid}', ${i})">Submit Answer</button>`}
                    </div>`;
                });
            }
            section.innerHTML = html;
        });
}

function submitAnswer(sid, index) {
    const ans = document.getElementById(`ans-${sid}-${index}`).value.trim();
    if (!ans) return showToast("Please write an answer", "error");

    fetch(API + "/answer", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: currentUser, student: sid, index, answer: ans })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "done") {
            showToast("Answer submitted successfully!");
            loadDoubts();
        }
    });
}

// ====================== ASSIGNMENTS ======================
function loadTeacherAssignments() {
    fetch(API + "/assignments")
        .then(r => r.json())
        .then(all => {
            const mine = Object.entries(all).filter(([_, a]) => a.teacher === currentUser);
            let html = `<h3>My Assignments <button onclick="showUploadForm()" class="action-btn">+ New Assignment</button></h3>`;

            if (!mine.length) {
                html += `<p class="empty-msg">You have not uploaded any assignments yet.</p>`;
            } else {
                for (let [aid, a] of mine) {
                    const count = Object.keys(a.submissions || {}).length;
                    html += `
                    <div class="assignment-item">
                        <strong>${a.title}</strong> <small>${a.uploaded_at}</small>
                        <div style="margin-top:10px;">
                            <a href="${API}/download_assignment/${aid}" target="_blank" class="btn-download">Download Assignment PDF</a>
                        </div>
                        <button onclick="toggleEl('subs-${aid}')">Submissions (${count})</button>
                        <div id="subs-${aid}" style="display:none; margin-top:15px;">
                            ${buildSubmissionsHTML(aid, a.submissions)}
                        </div>
                    </div>`;
                }
            }
            document.getElementById("teacher-assignments-section").innerHTML = html;
        });
}

function loadStudentAssignments() {
    fetch(API + "/assignments")
        .then(r => r.json())
        .then(all => {
            const section = document.getElementById("assignments-section");
            if (!section) return;

            const items = Object.entries(all || {});
            let html = `<h3>📚 Assignments</h3>`;

            if (!items.length) {
                section.innerHTML = html + `<p class="empty-msg">No assignments available right now.</p>`;
                return;
            }

            for (const [aid, a] of items) {
                const mySub = (a.submissions || {})[currentUser];
                const subStatus = mySub
                    ? `<span class="grade-badge" style="background:#2563eb;">Submitted</span>`
                    : `<span class="grade-badge" style="background:#9ca3af;">Not Submitted</span>`;
                const myDownloadBtn = mySub
                    ? `<a href="${API}/download_submission/${aid}/${currentUser}" target="_blank" class="btn-download">Download My Submission</a>`
                    : "";

                html += `
                    <div class="assignment-item">
                        <strong>${a.title}</strong>
                        <small>${a.uploaded_at || ""}</small>
                        <div style="margin-top:8px;">${subStatus}</div>
                        <div style="margin-top:10px; display:flex; gap:10px; flex-wrap:wrap;">
                            <a href="${API}/download_assignment/${aid}" target="_blank" class="btn-download">Download</a>
                            <button onclick="submitAssignment('${aid}')">Submit PDF</button>
                            ${myDownloadBtn}
                        </div>
                    </div>
                `;
            }

            section.innerHTML = html;
        })
        .catch(() => showToast("Failed to load assignments", "error"));
}

function submitAssignment(aid) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf";
    input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;

        const fd = new FormData();
        fd.append("assignment_id", aid);
        fd.append("student", currentUser);
        fd.append("file", file);

        fetch(API + "/submit_assignment", { method: "POST", body: fd })
            .then(r => r.json())
            .then(d => {
                if (d.status === "success") showToast("Assignment submitted successfully!");
                else showToast("Failed to submit assignment", "error");
            })
            .catch(() => showToast("Failed to submit assignment", "error"));
    };
    input.click();
}

function loadAssignments() {
    if (currentRole === "teacher") {
        const content = document.getElementById("content");
        content.innerHTML = `<div class="section" id="teacher-assignments-section"></div>`;
        loadTeacherAssignments();
        return;
    }

    const content = document.getElementById("content");
    content.innerHTML = `<div id="assignments-section"></div>`;
    loadStudentAssignments();
}

function buildSubmissionsHTML(aid, submissions) {
    if (!submissions || Object.keys(submissions).length === 0) {
        return `<p class="empty-msg">No submissions received yet.</p>`;
    }
    let html = "";
    for (let sid in submissions) {
        const s = submissions[sid];
        const graded = s.grade !== null;
        html += `
        <div class="submission-item">
            <strong>Student:</strong> ${sid}
            <a href="${API}/download_submission/${aid}/${sid}" target="_blank" class="btn-download">Download PDF</a>
            ${graded ? `<span class="grade-badge">${s.grade}/100</span>` : 
                       `<button onclick="toggleEl('grade-form-${aid}-${sid}')">Grade</button>`}
            <div id="grade-form-${aid}-${sid}" style="display:none; margin-top:10px;">
                <input type="number" id="g-${aid}-${sid}" min="0" max="100" placeholder="Grade" value="${s.grade || ''}">
                <input type="text" id="f-${aid}-${sid}" placeholder="Feedback" value="${s.feedback || ''}">
                <button onclick="saveGrade('${aid}','${sid}')">Save Grade</button>
            </div>
        </div>`;
    }
    return html;
}

function showUploadForm() {
    const title = prompt("Enter Assignment Title:");
    if (!title) return;

    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf";
    input.onchange = () => {
        if (input.files[0]) uploadAssignment(title, input.files[0]);
    };
    input.click();
}

function uploadAssignment(title, file) {
    const fd = new FormData();
    fd.append("teacher", currentUser);
    fd.append("title", title);
    fd.append("file", file);

    fetch(API + "/upload_assignment", { method: "POST", body: fd })
        .then(r => r.json())
        .then(d => {
            if (d.status === "success") {
                showToast("Assignment uploaded successfully!");
                loadTeacherAssignments();
            }
        });
}

function saveGrade(aid, sid) {
    const grade = parseInt(document.getElementById(`g-${aid}-${sid}`).value);
    const feedback = document.getElementById(`f-${aid}-${sid}`).value.trim();

    if (isNaN(grade) || grade < 0 || grade > 100) {
        return showToast("Please enter a valid grade (0-100)", "error");
    }

    fetch(API + "/grade_submission", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ assignment_id: aid, student: sid, grade, feedback })
    })
    .then(r => r.json())
    .then(d => {
        if (d.status === "success") {
            showToast("Grade saved successfully!");
            loadTeacherAssignments();
        }
    });
}

// ====================== PROGRESS CHART ======================
function loadStudentProgress() {
    fetch(API + `/student_grades/${currentUser}`)
        .then(r => r.json())
        .then(grades => {
            const section = document.getElementById("progress-section");
            if (!section) return;
            const graded = grades.filter(g => g.grade !== null && !isNaN(Number(g.grade)));
            const total = grades.length;
            const gradedCount = graded.length;
            const pendingCount = Math.max(total - gradedCount, 0);
            const avg = gradedCount ? (graded.reduce((sum, g) => sum + Number(g.grade), 0) / gradedCount) : 0;
            const top = gradedCount ? Math.max(...graded.map(g => Number(g.grade))) : 0;

            if (!graded.length) {
                section.innerHTML = `
                    <h3>My Progress</h3>
                    <div class="profile-panel" style="margin-top:14px;">
                        <div><strong>Total Assignments:</strong> ${total}</div>
                        <div><strong>Graded:</strong> ${gradedCount}</div>
                        <div><strong>Pending:</strong> ${pendingCount}</div>
                    </div>
                    <p class="empty-msg">No graded assignments yet.<br>Come back after your teacher grades your work.</p>
                `;
                return;
            }

            section.innerHTML = `
                <h3>My Progress</h3>
                <div class="profile-panel" style="margin-top:14px; margin-bottom:14px;">
                    <div><strong>Total:</strong> ${total}</div>
                    <div><strong>Graded:</strong> ${gradedCount}</div>
                    <div><strong>Pending:</strong> ${pendingCount}</div>
                    <div><strong>Average:</strong> ${avg.toFixed(1)}%</div>
                    <div><strong>Top Score:</strong> ${top}%</div>
                </div>
                <div class="chart-wrap">
                    <h4>Assignment-wise Performance</h4>
                    <canvas id="progress-bar-chart"></canvas>
                </div>
                <div class="chart-wrap">
                    <h4>Performance Distribution</h4>
                    <canvas id="progress-split-chart"></canvas>
                </div>
            `;

            let good = 0;
            let average = 0;
            let low = 0;
            graded.forEach(g => {
                const val = Number(g.grade);
                if (val >= 75) good += 1;
                else if (val >= 50) average += 1;
                else low += 1;
            });

            if (progressChart) {
                if (Array.isArray(progressChart)) {
                    progressChart.forEach(ch => ch && ch.destroy && ch.destroy());
                } else if (progressChart.destroy) {
                    progressChart.destroy();
                }
            }

            if (typeof Chart === "undefined") {
                const totalSlices = good + average + low || 1;
                const goodPct = Math.round((good / totalSlices) * 100);
                const avgPct = Math.round((average / totalSlices) * 100);
                const lowPct = 100 - goodPct - avgPct;

                section.innerHTML += `
                    <div class="fallback-pie-wrap">
                        <div class="fallback-pie" style="background: conic-gradient(#22c55e 0% ${goodPct}%, #f59e0b ${goodPct}% ${goodPct + avgPct}%, #ef4444 ${goodPct + avgPct}% 100%);"></div>
                        <div class="fallback-legend">
                            <p><span class="dot good"></span> Excellent: ${good} (${goodPct}%)</p>
                            <p><span class="dot avg"></span> Average: ${average} (${avgPct}%)</p>
                            <p><span class="dot low"></span> Needs Work: ${low} (${lowPct}%)</p>
                        </div>
                    </div>
                `;
                return;
            }

            try {
                const barChart = new Chart(document.getElementById("progress-bar-chart"), {
                type: "bar",
                data: {
                    labels: graded.map(g => g.title || "Assignment"),
                    datasets: [{
                        label: "Grade (%)",
                        data: graded.map(g => Number(g.grade)),
                        backgroundColor: graded.map(g => {
                            const val = Number(g.grade);
                            if (val >= 75) return "#22c55e";
                            if (val >= 50) return "#f59e0b";
                            return "#ef4444";
                        }),
                        borderWidth: 1,
                        borderRadius: 8
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        y: {
                            min: 0,
                            max: 100,
                            ticks: { stepSize: 10 }
                        }
                    },
                    plugins: {
                        legend: { display: false }
                    }
                }
            });

                const splitChart = new Chart(document.getElementById("progress-split-chart"), {
                type: "doughnut",
                data: {
                    labels: ["Excellent (75+) ", "Average (50-74)", "Needs Work (<50)"],
                    datasets: [{
                        label: "Assignment Performance Split",
                        data: [good, average, low],
                        backgroundColor: ["#22c55e", "#f59e0b", "#ef4444"],
                        borderColor: "#ffffff",
                        borderWidth: 2
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: "bottom" },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => `${ctx.label}: ${ctx.raw}`
                            }
                        }
                    }
                }
            });

                progressChart = [barChart, splitChart];
            } catch (e) {
                section.innerHTML += `<p class="empty-msg">Unable to draw charts right now, but grade summary is available above.</p>`;
            }

            section.innerHTML += `
                <div class="section" style="margin-top:18px;">
                    <h3>Grade Details</h3>
                    ${graded.map(g => `<div class="assignment-item"><strong>${g.title}</strong> <span class="grade-badge">${g.grade}%</span><br><small>${g.feedback || "No feedback yet"}</small></div>`).join("")}
                </div>
            `;
        })
        .catch(() => showToast("Failed to load progress chart", "error"));
}

// ====================== CHAT ======================
function toggleChat(tid) {
    const content = document.getElementById("content");
    content.innerHTML = `
        <h3>💬 Chat with Teacher ${tid}</h3>
        <div class="chat-panel">
            <div class="chat-body" id="chat-body"></div>
            <div class="chat-input-row">
                <input type="text" id="chat-input" placeholder="Type your message..." 
                       onkeypress="if(event.key==='Enter') sendStudentMessage('${tid}')">
                <button onclick="sendStudentMessage('${tid}')">Send</button>
            </div>
        </div>
        <button onclick="loadStudentDashboard()" class="action-btn">← Back to Dashboard</button>
    `;
    loadChat(tid);
}

function loadChat(tid) {
    fetch(API + `/get_messages/${tid}/${currentUser}`)
        .then(r => r.json())
        .then(msgs => {
            const body = document.getElementById("chat-body");
            body.innerHTML = msgs.map(m => `
                <div class="chat-bubble ${m.from === "student" ? "bubble-out" : "bubble-in"}">
                    <div class="bubble-text">${m.text}</div>
                    <small>${m.time}</small>
                </div>
            `).join("");
            body.scrollTop = body.scrollHeight;
        });
}

function sendStudentMessage(tid) {
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;

    fetch(API + "/send_message", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: tid, student: currentUser, from_role: "student", text })
    })
    .then(() => {
        input.value = "";
        loadChat(tid);
    });
}

function sendTeacherMessage(sid) {
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;

    fetch(API + "/send_message", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ teacher: currentUser, student: sid, from_role: "teacher", text })
    })
    .then(() => {
        input.value = "";
        loadChatAsTeacher(sid);
    });
}

function loadChatAsTeacher(sid) {
    fetch(API + `/get_messages/${currentUser}/${sid}`)
        .then(r => r.json())
        .then(msgs => {
            const body = document.getElementById("chat-body");
            body.innerHTML = msgs.map(m => `
                <div class="chat-bubble ${m.from === "teacher" ? "bubble-out" : "bubble-in"}">
                    <div class="bubble-text">${m.text}</div>
                    <small>${m.time}</small>
                </div>
            `).join("");
            body.scrollTop = body.scrollHeight;
        });
}

function openTeacherChat(sid) {
    const content = document.getElementById("content");
    content.innerHTML = `
        <h3>💬 Chat with Student ${sid}</h3>
        <div class="chat-panel">
            <div class="chat-body" id="chat-body"></div>
            <div class="chat-input-row">
                <input type="text" id="chat-input" placeholder="Type your message..."
                       onkeypress="if(event.key==='Enter') sendTeacherMessage('${sid}')">
                <button onclick="sendTeacherMessage('${sid}')">Send</button>
            </div>
        </div>
        <button onclick="loadChats()" class="action-btn">← Back</button>
    `;
    loadChatAsTeacher(sid);
}

function loadChats() {
    const content = document.getElementById("content");

    if (currentRole === "student") {
        fetch(API + "/teachers")
            .then(r => r.json())
            .then(teachers => {
                let html = `<h3>💬 Teachers</h3>`;
                const ids = Object.keys(teachers || {});
                if (!ids.length) {
                    html += `<p class="empty-msg">No teachers available.</p>`;
                } else {
                    ids.forEach(tid => {
                        html += `<button class="action-btn" style="margin:6px 0;" onclick="toggleChat('${tid}')">Chat with ${teachers[tid].name || tid}</button><br>`;
                    });
                }
                content.innerHTML = html;
            });
        return;
    }

    fetch(API + "/teachers")
        .then(r => r.json())
        .then(teachers => {
            const mine = teachers[currentUser] || {};
            const students = Object.keys(mine.messages || {});

            let html = `<h3>💬 Student Conversations</h3>`;
            if (!students.length) {
                html += `<p class="empty-msg">No conversations yet.</p>`;
            } else {
                students.forEach(sid => {
                    html += `<button class="action-btn" style="margin:6px 0;" onclick="openTeacherChat('${sid}')">Open chat with ${sid}</button><br>`;
                });
            }
            content.innerHTML = html;
        });
}

function loadDoubtsForCurrentUser() {
    if (currentRole === "teacher") {
        const content = document.getElementById("content");
        content.innerHTML = `<div class="section" id="doubts-section"></div>`;
        loadDoubts();
        return;
    }

    fetch(API + "/teachers")
        .then(r => r.json())
        .then(teachers => {
            const content = document.getElementById("content");
            let html = `<h3>❓ My Doubts</h3>`;

            for (const tid in teachers) {
                const t = teachers[tid];
                const myDoubts = (t.doubts && t.doubts[currentUser]) ? t.doubts[currentUser] : [];
                if (!myDoubts.length) continue;

                html += `<h4>${t.name} (${t.subject || "-"})</h4>`;
                myDoubts.forEach(d => {
                    html += `
                        <div class="card">
                            <p><strong>Q:</strong> ${d.question}</p>
                            <p><strong>A:</strong> ${d.answer || "Pending"}</p>
                        </div>
                    `;
                });
            }

            content.innerHTML = html === `<h3>❓ My Doubts</h3>`
                ? `${html}<p class="empty-msg">No doubts asked yet. Use Teachers section to ask one.</p>`
                : html;
        });
}

function performGlobalSearch() {
    const input = document.getElementById("global-search");
    if (!input) return;

    const query = input.value.trim();
    if (!query || query.length < 2) {
        alert("Please enter at least 2 characters to search.");
        return;
    }

    fetch(API + "/search?q=" + encodeURIComponent(query))
        .then(r => r.json())
        .then(results => {
            if (!results.length) {
                alert("No results found for: " + query);
                return;
            }

            let msg = "Search Results:\n\n";
            results.forEach(item => {
                if (item.type === "teacher") msg += `Teacher: ${item.name} (${item.subject || 'N/A'})\n`;
                else if (item.type === "assignment") msg += `Assignment: ${item.title}\n`;
                else msg += `${item.type}: ${item.name || item.title || ""}\n`;
            });
            alert(msg);
        })
        .catch(() => showToast("Search failed", "error"));
}

function logout() {
    if (!confirm("Are you sure you want to logout?")) return;
    localStorage.clear();
    window.location.href = "index.html";
}

// ====================== UTILITIES ======================
function toggleEl(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = (el.style.display === "none") ? "block" : "none";
}

// Make all functions available globally
window.loadStudentDashboard = loadStudentDashboard;
window.loadTeacherDashboard = loadTeacherDashboard;
window.saveTimetable = saveTimetable;
window.toggleDoubtForm = toggleDoubtForm;
window.toggleChat = toggleChat;
window.showUploadForm = showUploadForm;
window.saveGrade = saveGrade;
window.sendStudentMessage = sendStudentMessage;
window.sendTeacherMessage = sendTeacherMessage;
window.openTeacherChat = openTeacherChat;
window.showToast = showToast;
window.performGlobalSearch = performGlobalSearch;
window.logout = logout;
window.loadHome = loadHome;
window.loadProfileEditor = loadProfileEditor;
window.pickProfilePhoto = pickProfilePhoto;
window.pickTimetablePhoto = pickTimetablePhoto;
window.addAvailabilitySlot = addAvailabilitySlot;
window.deleteAvailabilitySlot = deleteAvailabilitySlot;
window.openAppointmentsForTeacher = openAppointmentsForTeacher;
window.renderAppointmentSlots = renderAppointmentSlots;
window.selectAppointmentDate = selectAppointmentDate;
window.changeAppointmentMonth = changeAppointmentMonth;
window.bookAppointment = bookAppointment;
window.saveProfileInfo = saveProfileInfo;
window.loadTeachers = loadTeachers;
window.loadAssignments = loadAssignments;
window.loadChats = loadChats;
window.loadDoubtsForCurrentUser = loadDoubtsForCurrentUser;