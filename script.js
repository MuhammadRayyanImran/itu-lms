import { auth, db } from "./firebase-config.js";
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
    collection, addDoc, getDocs, doc, setDoc, deleteDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

let currentUser = null;
let isRegisterMode = false;
let cachedCourses = [];
let cachedAssignments = [];
let currentFilter = "all";
let courseSearchQuery = "";
let activePage = "home";

// Elements
const portalBtn = document.getElementById("portalBtn");
const portalBtnText = document.getElementById("portalBtnText");
const openAddCourseBtn = document.getElementById("openAddCourseBtn");
const openAddAssignmentBtn = document.getElementById("openAddAssignmentBtn");
const coursesContainer = document.getElementById("coursesContainer");
const assignmentsContainer = document.getElementById("assignmentsContainer");
const statsBar = document.getElementById("statsBar");
const courseControls = document.getElementById("courseControls");
const assignmentControls = document.getElementById("assignmentControls");
const themeToggleBtn = document.getElementById("themeToggleBtn");

// Toast Notification helper
function showToast(message, type = "success") {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// Dark Mode Toggle
if (localStorage.getItem("itu-theme") === "dark") {
    document.body.classList.add("dark-mode");
    themeToggleBtn.textContent = "☀️";
}
themeToggleBtn.addEventListener("click", () => {
    document.body.classList.toggle("dark-mode");
    const isDark = document.body.classList.contains("dark-mode");
    themeToggleBtn.textContent = isDark ? "☀️" : "🌙";
    localStorage.setItem("itu-theme", isDark ? "dark" : "light");
});

// Multi-Page View Switcher
function switchPage(pageId) {
    activePage = pageId;

    document.querySelectorAll(".page-view").forEach(section => {
        section.classList.remove("active-view");
    });
    const target = document.getElementById(pageId);
    if (target) {
        target.classList.add("active-view");
    }

    document.querySelectorAll(".navbar nav a.nav-link").forEach(link => {
        link.classList.toggle("active-link", link.dataset.page === pageId);
    });

    if (statsBar) {
        statsBar.style.display = currentUser && pageId !== "gpa" ? "block" : "none";
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-page]").forEach(el => {
    el.addEventListener("click", (e) => {
        e.preventDefault();
        switchPage(el.dataset.page);
    });
});

// Modal helpers
const openModal = (id) => document.getElementById(id).classList.add("active");
const closeModal = (id) => document.getElementById(id).classList.remove("active");

document.querySelectorAll(".modal-close").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
});
document.querySelectorAll(".modal-overlay").forEach(overlay => {
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.classList.remove("active");
    });
});

// Portal button
portalBtn.addEventListener("click", async () => {
    if (currentUser) {
        if (confirm(`Logged in as ${currentUser.email}\nDo you want to Log Out?`)) {
            await signOut(auth);
            showToast("Logged out successfully");
        }
    } else {
        openModal("authModal");
    }
});

// Switch Login / Register
const authSwitchLink = document.getElementById("authSwitchLink");
authSwitchLink.addEventListener("click", () => {
    isRegisterMode = !isRegisterMode;
    document.getElementById("authTitle").textContent = isRegisterMode ? "Create Account" : "Login to ITU Nexus";
    document.getElementById("authSubmitBtn").textContent = isRegisterMode ? "Register" : "Log In";
    document.getElementById("nameGroup").style.display = isRegisterMode ? "block" : "none";
    document.getElementById("authSwitchText").textContent = isRegisterMode ? "Already have an account?" : "New here?";
    authSwitchLink.textContent = isRegisterMode ? "Log In" : "Create an account";
    document.getElementById("authError").textContent = "";
});

// Auth Submit
document.getElementById("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const name = document.getElementById("authName").value.trim();
    const errEl = document.getElementById("authError");
    errEl.textContent = "";

    try {
        if (isRegisterMode) {
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            await setDoc(doc(db, "users", cred.user.uid), {
                name: name || email.split("@")[0],
                email,
                createdAt: serverTimestamp()
            });
            showToast("Account created! Welcome to ITU Nexus");
        } else {
            await signInWithEmailAndPassword(auth, email, password);
            showToast("Welcome back!");
        }
        closeModal("authModal");
        document.getElementById("authForm").reset();
    } catch (err) {
        errEl.textContent = err.message.replace("Firebase: ", "");
    }
});

// Search & Filter Listeners
document.getElementById("courseSearch").addEventListener("input", (e) => {
    courseSearchQuery = e.target.value.trim().toLowerCase();
    renderCourses();
});

document.querySelectorAll(".pill").forEach(pill => {
    pill.addEventListener("click", () => {
        document.querySelectorAll(".pill").forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        currentFilter = pill.dataset.filter;
        renderAssignments();
    });
});

// Watch Auth State
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
        portalBtnText.textContent = `Logout (${user.email.split("@")[0]})`;
        openAddCourseBtn.style.display = "inline-block";
        openAddAssignmentBtn.style.display = "inline-block";
        statsBar.style.display = activePage === "gpa" ? "none" : "block";
        courseControls.style.display = "flex";
        assignmentControls.style.display = "flex";
        await loadAllData();
    } else {
        portalBtnText.textContent = "Student Portal";
        openAddCourseBtn.style.display = "none";
        openAddAssignmentBtn.style.display = "none";
        statsBar.style.display = "none";
        courseControls.style.display = "none";
        assignmentControls.style.display = "none";
        coursesContainer.innerHTML = `
            <div class="empty-card">
                <span>🔒</span>
                <h3>Login Required</h3>
                <p>Click <strong>Student Portal</strong> to view and manage ITU courses.</p>
            </div>`;
        assignmentsContainer.innerHTML = `
            <div class="empty-card">
                <span>📝</span>
                <h3>No Assignments Yet</h3>
                <p>Log in to view and track your assignments.</p>
            </div>`;
        const gpaBody = document.getElementById("gpa-courses-body");
        if (gpaBody) {
            gpaBody.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align:center; padding: 24px; color: var(--text-muted);">
                        Log in via <strong>Student Portal</strong> to load your courses into the GPA calculator.
                    </td>
                </tr>`;
        }
        const gpaVal = document.getElementById("live-gpa-value");
        const gpaCredits = document.getElementById("live-gpa-credits");
        if (gpaVal) gpaVal.textContent = "0.00";
        if (gpaCredits) gpaCredits.textContent = "0 Credit Hours";
    }
});

// Load Data from Firestore
async function loadAllData() {
    const courseSnap = await getDocs(collection(db, "courses"));
    cachedCourses = courseSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const assignSnap = await getDocs(collection(db, "assignments"));
    cachedAssignments = assignSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    updateStats();
    renderCourses();
    renderAssignments();
    populateCourseDropdown();
    renderGpaCalculator(cachedCourses);
}

function updateStats() {
    const totalCourses = cachedCourses.length;
    const totalAssigns = cachedAssignments.length;
    const doneAssigns = cachedAssignments.filter(a =>
        currentUser && (a.completedBy || []).includes(currentUser.uid)
    ).length;
    const pendingAssigns = totalAssigns - doneAssigns;
    const pct = totalAssigns === 0 ? 0 : Math.round((doneAssigns / totalAssigns) * 100);

    document.getElementById("statCourses").textContent = totalCourses;
    document.getElementById("statPending").textContent = pendingAssigns;
    document.getElementById("statProgress").textContent = `${pct}%`;
    document.getElementById("progressFill").style.width = `${pct}%`;
}

function getDeadlineBadge(dateStr, isDone) {
    if (isDone || !dateStr) return "";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dateStr + "T00:00:00");
    const diffDays = Math.round((due - today) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) return `<span class="badge overdue" style="margin-left:6px;">Overdue</span>`;
    if (diffDays <= 2) return `<span class="badge soon" style="margin-left:6px;">Due Soon</span>`;
    return "";
}

function renderCourses() {
    const filtered = cachedCourses.filter(c =>
        c.name.toLowerCase().includes(courseSearchQuery) ||
        c.code.toLowerCase().includes(courseSearchQuery) ||
        c.instructor.toLowerCase().includes(courseSearchQuery)
    );

    if (filtered.length === 0) {
        coursesContainer.innerHTML = `
            <div class="empty-card">
                <span>📚</span>
                <h3>${courseSearchQuery ? "No Matching Courses" : "No Courses Added Yet"}</h3>
                <p>${courseSearchQuery ? "Try a different keyword." : "Click <strong>+ Add Course</strong> to create your first ITU course."}</p>
            </div>`;
        return;
    }

    coursesContainer.innerHTML = `<div class="grid-cards">${filtered.map(c => {
        const count = cachedAssignments.filter(a => a.courseId === c.id).length;
        return `
        <div class="lms-card">
            <span class="badge">${c.code}</span>
            <span class="badge" style="margin-left:6px;background:rgba(0,184,148,0.12);color:#00897b;">${count} Task${count === 1 ? "" : "s"}</span>
            <h3>${c.name}</h3>
            <p style="font-size:13px;color:var(--text-muted);margin:4px 0;">Instructor: <strong>${c.instructor}</strong></p>
            <p style="font-size:13px;color:var(--text-muted);margin-top:8px;">${c.description}</p>
            <div class="card-actions">
                <button class="btn-outline" onclick="window.viewCourseDetails('${c.id}')">Details</button>
                <button class="btn-outline" onclick="window.editCourse('${c.id}')">Edit</button>
                <button class="btn-danger" onclick="window.deleteCourse('${c.id}')">Delete</button>
            </div>
        </div>`;
    }).join("")}</div>`;
}

function renderAssignments() {
    let list = [...cachedAssignments].sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""));

    list = list.filter(a => {
        const isDone = currentUser && (a.completedBy || []).includes(currentUser.uid);
        if (currentFilter === "pending") return !isDone;
        if (currentFilter === "completed") return isDone;
        return true;
    });

    if (list.length === 0) {
        assignmentsContainer.innerHTML = `
            <div class="empty-card">
                <span>📝</span>
                <h3>No Assignments Found</h3>
                <p>Switch filters or click <strong>+ Add Assignment</strong> to add a new task.</p>
            </div>`;
        return;
    }

    assignmentsContainer.innerHTML = `<div class="grid-cards">${list.map(a => {
        const course = cachedCourses.find(c => c.id === a.courseId);
        const completedBy = a.completedBy || [];
        const isDone = currentUser && completedBy.includes(currentUser.uid);

        return `
        <div class="lms-card">
            <span class="badge ${isDone ? "done" : "pending"}">${isDone ? "Completed" : "Pending"}</span>
            <span class="badge" style="margin-left:6px;">${course ? course.code : "Course"}</span>
            ${getDeadlineBadge(a.deadline, isDone)}
            <h3>${a.title}</h3>
            <p style="font-size:13px;color:var(--text-muted);margin:6px 0;">${a.description}</p>
            <p style="font-size:12px;color:var(--text-main);">Deadline: <strong>${a.deadline}</strong></p>
            ${a.fileName ? `<div class="file-chip">📎 ${a.fileName}</div>` : ""}
            <div class="card-actions">
                <button class="${isDone ? "btn-outline" : "btn-primary"}" onclick="window.toggleComplete('${a.id}', ${isDone})">
                    ${isDone ? "Mark Pending" : "Mark Completed"}
                </button>
                ${a.fileData ? `<button class="btn-outline" onclick="window.viewAssignmentFile('${a.id}')">View File</button>` : ""}
                <button class="btn-outline" onclick="window.editAssignment('${a.id}')">Edit</button>
                <button class="btn-danger" onclick="window.deleteAssignment('${a.id}')">Delete</button>
            </div>
        </div>`;
    }).join("")}</div>`;
}

function populateCourseDropdown() {
    const sel = document.getElementById("assignCourse");
    sel.innerHTML = cachedCourses.map(c => `<option value="${c.id}">${c.code} - ${c.name}</option>`).join("");
}

// ===== Live GPA Calculator =====
const GRADE_POINTS = {
    "A": 4.0,
    "A-": 3.67,
    "B+": 3.33,
    "B": 3.0,
    "B-": 2.67,
    "C+": 2.33,
    "C": 2.0,
    "C-": 1.67,
    "D+": 1.33,
    "D": 1.0,
    "F": 0.0
};

function getSavedGpaPrefs() {
    try {
        return JSON.parse(localStorage.getItem("ituNexusGpaPrefs") || "{}");
    } catch {
        return {};
    }
}

function saveGpaPref(courseId, field, value) {
    const prefs = getSavedGpaPrefs();
    if (!prefs[courseId]) prefs[courseId] = { credits: 3, grade: "A" };
    prefs[courseId][field] = value;
    localStorage.setItem("ituNexusGpaPrefs", JSON.stringify(prefs));
}

function calculateLiveGPA() {
    const rows = document.querySelectorAll("#gpa-courses-body tr[data-course-id]");
    let totalPoints = 0;
    let totalCredits = 0;

    rows.forEach((row) => {
        const credits = parseFloat(row.querySelector(".gpa-credit-select").value) || 0;
        const grade = row.querySelector(".gpa-grade-select").value;
        const points = GRADE_POINTS[grade] ?? 0;
        const weighted = credits * points;

        row.querySelector(".gpa-points-cell").textContent = weighted.toFixed(2);
        totalPoints += weighted;
        totalCredits += credits;
    });

    const gpa = totalCredits > 0 ? totalPoints / totalCredits : 0;
    const gpaEl = document.getElementById("live-gpa-value");
    const creditsEl = document.getElementById("live-gpa-credits");

    if (gpaEl) gpaEl.textContent = gpa.toFixed(2);
    if (creditsEl) creditsEl.textContent = `${totalCredits} Credit Hours`;
}

function renderGpaCalculator(coursesList = []) {
    const tbody = document.getElementById("gpa-courses-body");
    if (!tbody) return;

    if (!coursesList.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align:center; padding: 24px; color: var(--text-muted);">
                    No courses found. Add a course above to calculate your GPA!
                </td>
            </tr>`;
        const gpaEl = document.getElementById("live-gpa-value");
        const creditsEl = document.getElementById("live-gpa-credits");
        if (gpaEl) gpaEl.textContent = "0.00";
        if (creditsEl) creditsEl.textContent = "0 Credit Hours";
        return;
    }

    const prefs = getSavedGpaPrefs();

    tbody.innerHTML = coursesList
        .map((course) => {
            const id = course.id || course.code;
            const saved = prefs[id] || { credits: 3, grade: "A" };
            const gradeOptions = Object.keys(GRADE_POINTS)
                .map(
                    (g) =>
                        `<option value="${g}" ${saved.grade === g ? "selected" : ""}>${g} (${GRADE_POINTS[g].toFixed(2)})</option>`
                )
                .join("");

            const creditOptions = [1, 2, 3, 4]
                .map(
                    (c) =>
                        `<option value="${c}" ${Number(saved.credits) === c ? "selected" : ""}>${c} CH</option>`
                )
                .join("");

            return `
                <tr data-course-id="${id}">
                    <td><span class="badge">${course.code || "N/A"}</span></td>
                    <td>${course.name || "Untitled Course"}</td>
                    <td>
                        <select class="gpa-select gpa-credit-select">${creditOptions}</select>
                    </td>
                    <td>
                        <select class="gpa-select gpa-grade-select">${gradeOptions}</select>
                    </td>
                    <td class="gpa-points-cell">0.00</td>
                </tr>`;
        })
        .join("");

    tbody.querySelectorAll(".gpa-select").forEach((select) => {
        select.addEventListener("change", (e) => {
            const row = e.target.closest("tr");
            const courseId = row.dataset.courseId;
            const field = e.target.classList.contains("gpa-credit-select") ? "credits" : "grade";
            saveGpaPref(courseId, field, e.target.value);
            calculateLiveGPA();
        });
    });

    calculateLiveGPA();
}

// Open Add Course Modal (Fresh)
openAddCourseBtn.addEventListener("click", () => {
    document.getElementById("editCourseId").value = "";
    document.getElementById("courseModalTitle").textContent = "Add New Course";
    document.getElementById("courseSubmitBtn").textContent = "Save Course";
    document.getElementById("courseForm").reset();
    openModal("courseModal");
});

// Open Add Assignment Modal (Fresh)
openAddAssignmentBtn.addEventListener("click", () => {
    if (cachedCourses.length === 0) {
        showToast("Pehle kam az kam ek Course add karo!", "error");
        return;
    }
    document.getElementById("editAssignId").value = "";
    document.getElementById("assignModalTitle").textContent = "Add Assignment";
    document.getElementById("assignSubmitBtn").textContent = "Save Assignment";
    document.getElementById("assignmentForm").reset();
    document.getElementById("currentFileLabel").textContent = "";
    populateCourseDropdown();
    openModal("assignmentModal");
});

// Save / Update Course
document.getElementById("courseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("editCourseId").value;
    const payload = {
        name: document.getElementById("courseName").value.trim(),
        code: document.getElementById("courseCode").value.trim(),
        instructor: document.getElementById("courseInstructor").value.trim(),
        description: document.getElementById("courseDesc").value.trim()
    };

    if (editId) {
        await updateDoc(doc(db, "courses", editId), payload);
        showToast("Course updated!");
    } else {
        await addDoc(collection(db, "courses"), {
            ...payload,
            createdBy: currentUser.uid,
            createdAt: serverTimestamp()
        });
        showToast("Course added!");
    }
    document.getElementById("courseForm").reset();
    closeModal("courseModal");
    await loadAllData();
});

// Helper: Read file as Base64 Data URL
function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

// Save / Update Assignment (with File Upload)
document.getElementById("assignmentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("editAssignId").value;
    const fileInput = document.getElementById("assignFile");
    const file = fileInput.files[0];

    const payload = {
        courseId: document.getElementById("assignCourse").value,
        title: document.getElementById("assignTitle").value.trim(),
        description: document.getElementById("assignDesc").value.trim(),
        deadline: document.getElementById("assignDeadline").value
    };

    if (file) {
        if (file.size > 700 * 1024) {
            showToast("File 700KB se chhoti rakho (Firestore limit).", "error");
            return;
        }
        try {
            payload.fileName = file.name;
            payload.fileType = file.type || "application/octet-stream";
            payload.fileData = await readFileAsDataURL(file);
        } catch (err) {
            showToast("File read karne mein masla aaya!", "error");
            return;
        }
    }

    if (editId) {
        await updateDoc(doc(db, "assignments", editId), payload);
        showToast("Assignment updated!");
    } else {
        await addDoc(collection(db, "assignments"), {
            ...payload,
            completedBy: [],
            createdAt: serverTimestamp()
        });
        showToast("Assignment added!");
    }
    document.getElementById("assignmentForm").reset();
    document.getElementById("currentFileLabel").textContent = "";
    closeModal("assignmentModal");
    await loadAllData();
});

// Global Actions
window.editCourse = (courseId) => {
    const c = cachedCourses.find(x => x.id === courseId);
    if (!c) return;
    document.getElementById("editCourseId").value = c.id;
    document.getElementById("courseName").value = c.name;
    document.getElementById("courseCode").value = c.code;
    document.getElementById("courseInstructor").value = c.instructor;
    document.getElementById("courseDesc").value = c.description;
    document.getElementById("courseModalTitle").textContent = "Edit Course";
    document.getElementById("courseSubmitBtn").textContent = "Update Course";
    openModal("courseModal");
};

window.editAssignment = (assignId) => {
    const a = cachedAssignments.find(x => x.id === assignId);
    if (!a) return;
    populateCourseDropdown();
    document.getElementById("editAssignId").value = a.id;
    document.getElementById("assignCourse").value = a.courseId;
    document.getElementById("assignTitle").value = a.title;
    document.getElementById("assignDesc").value = a.description;
    document.getElementById("assignDeadline").value = a.deadline;
    document.getElementById("currentFileLabel").textContent = a.fileName
        ? `Current file: ${a.fileName} (nayi file choose karne par replace hogi)`
        : "";
    document.getElementById("assignModalTitle").textContent = "Edit Assignment";
    document.getElementById("assignSubmitBtn").textContent = "Update Assignment";
    openModal("assignmentModal");
};

window.viewCourseDetails = (courseId) => {
    const c = cachedCourses.find(x => x.id === courseId);
    if (!c) return;
    const courseAssigns = cachedAssignments.filter(a => a.courseId === courseId);

    document.getElementById("courseDetailsContent").innerHTML = `
        <span class="badge">${c.code}</span>
        <h2 style="margin:8px 0 4px;">${c.name}</h2>
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:10px;">Instructor: <strong>${c.instructor}</strong></p>
        <p style="font-size:14px;color:var(--text-main);margin-bottom:18px;">${c.description}</p>
        <hr style="border:none;border-top:1px solid var(--border-color);margin:14px 0;">
        <h3>Course Assignments (${courseAssigns.length})</h3>
        ${courseAssigns.length === 0
            ? `<p style="font-size:13px;color:var(--text-muted);margin-top:8px;">No assignments for this course yet.</p>`
            : courseAssigns.map(a => `
                <div style="background:var(--bg-soft);padding:10px 12px;border-radius:8px;margin-top:10px;border:1px solid var(--border-color);">
                    <strong>${a.title}</strong> <span style="font-size:12px;color:var(--text-muted);">(Due: ${a.deadline})</span>
                    <p style="font-size:13px;color:var(--text-muted);margin-top:4px;">${a.description}</p>
                </div>`).join("")}
    `;
    openModal("courseDetailsModal");
};

window.viewAssignmentFile = (assignId) => {
    const a = cachedAssignments.find(x => x.id === assignId);
    if (!a || !a.fileData) return;

    document.getElementById("fileViewerTitle").textContent = a.fileName || "Attached File";
    const container = document.getElementById("fileViewerContent");
    const type = a.fileType || "";

    if (type.startsWith("image/")) {
        container.innerHTML = `
            <div class="file-preview-box">
                <img src="${a.fileData}" alt="${a.fileName}">
            </div>
            <div style="margin-top:12px; text-align:right;">
                <a class="btn-primary" href="${a.fileData}" download="${a.fileName}" style="text-decoration:none; display:inline-block;">Download File</a>
            </div>`;
    } else if (type === "application/pdf") {
        container.innerHTML = `
            <div class="file-preview-box">
                <iframe src="${a.fileData}"></iframe>
            </div>
            <div style="margin-top:12px; text-align:right;">
                <a class="btn-primary" href="${a.fileData}" download="${a.fileName}" style="text-decoration:none; display:inline-block;">Download PDF</a>
            </div>`;
    } else {
        container.innerHTML = `
            <p style="font-size:14px; color:var(--text-muted); margin:14px 0;">
                Is file type ka direct preview browser support nahi karta. Download kar ke open karein:
            </p>
            <a class="btn-primary" href="${a.fileData}" download="${a.fileName}" style="text-decoration:none; display:inline-block;">Download ${a.fileName}</a>`;
    }

    openModal("fileViewerModal");
};

window.toggleComplete = async (assignId, currentlyDone) => {
    const a = cachedAssignments.find(x => x.id === assignId);
    if (!a) return;
    let completedBy = [...(a.completedBy || [])];
    if (currentlyDone) {
        completedBy = completedBy.filter(uid => uid !== currentUser.uid);
        showToast("Marked as Pending");
    } else if (!completedBy.includes(currentUser.uid)) {
        completedBy.push(currentUser.uid);
        showToast("Assignment Completed! 🎉");
    }
    await updateDoc(doc(db, "assignments", assignId), { completedBy });
    await loadAllData();
};

window.deleteCourse = async (courseId) => {
    if (!confirm("Delete this course?")) return;
    await deleteDoc(doc(db, "courses", courseId));
    showToast("Course deleted", "error");
    await loadAllData();
};

window.deleteAssignment = async (assignId) => {
    if (!confirm("Delete this assignment?")) return;
    await deleteDoc(doc(db, "assignments", assignId));
    showToast("Assignment deleted", "error");
    await loadAllData();
};

// ===== Floating Quick-Notes / Sticky Pad =====
const notesFabBtn = document.getElementById("notesFabBtn");
const notesPanel = document.getElementById("notesPanel");
const closeNotesBtn = document.getElementById("closeNotesBtn");
const quickNotesInput = document.getElementById("quickNotesInput");
const clearNotesBtn = document.getElementById("clearNotesBtn");
const notesStatus = document.getElementById("notesStatus");

const NOTES_STORAGE_KEY = "ituNexusQuickNotes";

if (quickNotesInput) {
    quickNotesInput.value = localStorage.getItem(NOTES_STORAGE_KEY) || "";

    let saveTimer;
    quickNotesInput.addEventListener("input", () => {
        if (notesStatus) notesStatus.textContent = "Saving...";
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            localStorage.setItem(NOTES_STORAGE_KEY, quickNotesInput.value);
            if (notesStatus) notesStatus.textContent = "Auto-saved ✓";
        }, 300);
    });
}

if (notesFabBtn && notesPanel) {
    notesFabBtn.addEventListener("click", () => {
        notesPanel.classList.toggle("open");
    });
}

if (closeNotesBtn && notesPanel) {
    closeNotesBtn.addEventListener("click", () => {
        notesPanel.classList.remove("open");
    });
}

if (clearNotesBtn && quickNotesInput) {
    clearNotesBtn.addEventListener("click", () => {
        if (!quickNotesInput.value.trim()) return;
        if (confirm("Clear all quick notes?")) {
            quickNotesInput.value = "";
            localStorage.removeItem(NOTES_STORAGE_KEY);
            if (notesStatus) notesStatus.textContent = "Cleared";
            showToast("Quick notes cleared");
        }
    });
}