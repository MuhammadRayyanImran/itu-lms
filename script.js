import { auth, db } from "./firebase-config.js";
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    sendPasswordResetEmail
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

// Elements
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const mobileMenuBtn = document.getElementById("mobileMenuBtn");
const portalBtn = document.getElementById("portalBtn");
const portalBtnText = document.getElementById("portalBtnText");
const syncStatusText = document.getElementById("syncStatusText");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const userSub = document.getElementById("userSub");
const courseControls = document.getElementById("courseControls");
const assignmentControls = document.getElementById("assignmentControls");
const themeToggleBtn = document.getElementById("themeToggleBtn");
const themeToggleBtnMobile = document.getElementById("themeToggleBtnMobile");

// Helper: Check if deadline has passed
function isDeadlinePassed(dateStr) {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dateStr + "T23:59:59");
    return new Date() > due;
}

// Helper: Get current user's submission for an assignment
function getUserSubmission(assignment) {
    if (!currentUser || !assignment.submissions) return null;
    return assignment.submissions[currentUser.uid] || null;
}

// Toast
function showToast(message, type = "success") {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// Theme
function applyTheme(isDark) {
    document.body.classList.toggle("dark-mode", isDark);
    document.getElementById("themeIcon").textContent = isDark ? "☀️" : "🌙";
    document.getElementById("themeLabel").textContent = isDark ? "Light Mode" : "Dark Mode";
    if (themeToggleBtnMobile) themeToggleBtnMobile.textContent = isDark ? "☀️" : "🌙";
    localStorage.setItem("itu-theme", isDark ? "dark" : "light");
}
applyTheme(localStorage.getItem("itu-theme") === "dark");
themeToggleBtn.addEventListener("click", () => applyTheme(!document.body.classList.contains("dark-mode")));
if (themeToggleBtnMobile) {
    themeToggleBtnMobile.addEventListener("click", () => applyTheme(!document.body.classList.contains("dark-mode")));
}

// Mobile Sidebar Drawer
function toggleSidebar(force) {
    const open = typeof force === "boolean" ? force : !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", open);
    sidebarBackdrop.classList.toggle("open", open);
}
if (mobileMenuBtn) mobileMenuBtn.addEventListener("click", () => toggleSidebar());
sidebarBackdrop.addEventListener("click", () => toggleSidebar(false));

// Multi-Page View Switcher
function switchPage(pageId) {
    document.querySelectorAll(".page-view").forEach(s => s.classList.remove("active-view"));
    const target = document.getElementById(pageId);
    if (target) target.classList.add("active-view");
    document.querySelectorAll(".sidebar-nav .nav-item").forEach(link => {
        link.classList.toggle("active-link", link.dataset.page === pageId);
    });
    toggleSidebar(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll("[data-page]").forEach(el => {
    el.addEventListener("click", (e) => {
        e.preventDefault();
        switchPage(el.dataset.page);
    });
});

// Modals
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

// Slide-Over Course Drawer
const drawerOverlay = document.getElementById("courseDrawerOverlay");
const closeCourseDrawer = () => drawerOverlay.classList.remove("active");
document.getElementById("closeDrawerBtn").addEventListener("click", closeCourseDrawer);
drawerOverlay.addEventListener("click", (e) => {
    if (e.target === drawerOverlay) closeCourseDrawer();
});

window.openCourseDrawer = (courseId) => {
    const c = cachedCourses.find(x => x.id === courseId);
    if (!c) return;
    const tasks = cachedAssignments
        .filter(a => a.courseId === courseId)
        .sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""));

    document.getElementById("drawerCourseCode").textContent = c.code;
    document.getElementById("drawerCourseTitle").textContent = c.name;

    document.getElementById("courseDrawerContent").innerHTML = `
        <p style="font-size:13px; color:var(--text-muted); margin-bottom:6px;">
            Instructor: <strong style="color:var(--text-main);">${c.instructor}</strong>
        </p>
        ${c.tag ? `<p style="font-size:12px; color:var(--text-muted); margin-bottom:14px;">${c.tag}</p>` : ""}
        <p style="font-size:14px; line-height:1.6; color:var(--text-main); margin-bottom:20px;">${c.description}</p>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <h3 style="font-size:14px;">Course Assignments (${tasks.length})</h3>
            <button class="btn-outline-sm" onclick="window.addTaskForCourse('${c.id}')">+ Add task</button>
        </div>
        ${tasks.length === 0
            ? `<p style="font-size:13px; color:var(--text-muted); padding:12px 0;">No assignments linked to this course yet.</p>`
            : tasks.map(a => {
                const sub = getUserSubmission(a);
                const pastDue = isDeadlinePassed(a.deadline);
                return `
                <div class="drawer-task">
                    <div style="display:flex; justify-content:space-between; gap:8px; align-items:center;">
                        <strong style="font-size:13.5px;">${a.title}</strong>
                        <span class="badge ${sub ? 'done' : (pastDue ? 'overdue' : 'pending')}">${sub ? 'Submitted' : (pastDue ? 'Missing' : 'Assigned')}</span>
                    </div>
                    <p style="font-size:12px; color:var(--text-muted); margin:4px 0 8px;">Due: ${a.deadline}</p>
                    ${sub ? `<div class="file-chip" style="margin-bottom:8px;">📄 ${sub.fileName}</div>` : ""}
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        ${sub
                            ? `<button class="btn-outline-sm" onclick="window.viewSubmittedFile('${a.id}')">View Submitted</button>
                               ${!pastDue ? `<button class="btn-danger" onclick="window.unsubmitWork('${a.id}')">Unsubmit</button>` : `<span style="font-size:11px;color:var(--text-muted);">Deadline passed</span>`}`
                            : `<button class="btn-primary" style="padding:6px 12px;font-size:12px;" onclick="window.openSubmitModal('${a.id}')">Submit Work</button>`
                        }
                    </div>
                </div>`;
            }).join("")}
    `;

    document.getElementById("courseDrawerActions").innerHTML = `
        <button class="btn-outline" onclick="closeCourseDrawer(); window.editCourse('${c.id}')">Edit Course</button>
        <button class="btn-danger" onclick="closeCourseDrawer(); window.deleteCourse('${c.id}')">Delete</button>
    `;

    drawerOverlay.classList.add("active");
};

window.addTaskForCourse = (courseId) => {
    closeCourseDrawer();
    openNewAssignmentModal(courseId);
};

// Portal Sign In / Out
portalBtn.addEventListener("click", async () => {
    if (currentUser) {
        if (confirm(`Signed in as ${currentUser.email}\nSign out now?`)) {
            await signOut(auth);
            showToast("Signed out");
        }
    } else {
        openModal("authModal");
    }
});

// Switch Login / Register
const authSwitchLink = document.getElementById("authSwitchLink");
const forgotPasswordLink = document.getElementById("forgotPasswordLink");

authSwitchLink.addEventListener("click", () => {
    isRegisterMode = !isRegisterMode;
    document.getElementById("authTitle").textContent = isRegisterMode ? "Create Account" : "Sign in to ITU Nexus";
    document.getElementById("authSubmitBtn").textContent = isRegisterMode ? "Register" : "Sign In";
    document.getElementById("nameGroup").style.display = isRegisterMode ? "block" : "none";
    document.getElementById("authSwitchText").textContent = isRegisterMode ? "Already have an account?" : "New here?";
    authSwitchLink.textContent = isRegisterMode ? "Sign In" : "Create an account";
    document.getElementById("authError").textContent = "";
    if (forgotPasswordLink) forgotPasswordLink.style.display = isRegisterMode ? "none" : "inline";
});

// Forgot Password
if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener("click", async () => {
        const email = document.getElementById("authEmail").value.trim();
        const errEl = document.getElementById("authError");
        errEl.style.color = "var(--danger)";
        errEl.textContent = "";

        if (!email) {
            errEl.textContent = "Pehle apna email address upar box mein likho.";
            document.getElementById("authEmail").focus();
            return;
        }

        try {
            await sendPasswordResetEmail(auth, email);
            errEl.style.color = "var(--green)";
            errEl.textContent = "Password reset link bhej diya gaya hai! Inbox aur Spam check karo.";
            showToast("Reset email sent!");
        } catch (err) {
            errEl.textContent = err.message.replace("Firebase: ", "");
        }
    });
}

// Auth Submit
document.getElementById("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;
    const name = document.getElementById("authName").value.trim();
    const errEl = document.getElementById("authError");
    errEl.style.color = "var(--danger)";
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

// Search & Filters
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

// Auth State
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
        const shortName = user.email.split("@")[0];
        userAvatar.textContent = shortName.slice(0, 2).toUpperCase();
        userName.textContent = shortName;
        userSub.textContent = "AI-26 • ITU";
        portalBtnText.textContent = "↪ Sign out";
        syncStatusText.textContent = "Firestore synced";
        courseControls.style.display = "flex";
        assignmentControls.style.display = "flex";
        await loadAllData();
    } else {
        userAvatar.textContent = "ST";
        userName.textContent = "Guest Student";
        userSub.textContent = "Not signed in";
        portalBtnText.textContent = "↪ Sign in";
        syncStatusText.textContent = "Sign in to sync";
        courseControls.style.display = "none";
        assignmentControls.style.display = "none";
        cachedCourses = [];
        cachedAssignments = [];
        updateStats();
        renderSignedOutStates();
    }
});

function renderSignedOutStates() {
    document.getElementById("dashboardCoursesGrid").innerHTML = `<div class="empty-card"><span>🔒</span><h3>Sign in to load your workspace</h3><p>Click <strong>Sign in</strong> in the sidebar to sync your ITU courses from Firestore.</p></div>`;
    document.getElementById("upcomingDeadlinesList").innerHTML = `<div class="empty-mini">Sign in to view upcoming deadlines.</div>`;
    document.getElementById("coursesContainer").innerHTML = `<div class="empty-card"><span>🔒</span><h3>Sign in Required</h3><p>Click <strong>Sign in</strong> to view and manage courses.</p></div>`;
    document.getElementById("assignmentsContainer").innerHTML = `<div class="empty-card"><span>📝</span><h3>No Assignments Yet</h3><p>Sign in to view and submit assignments.</p></div>`;
}

// Firestore Load
async function loadAllData() {
    const courseSnap = await getDocs(collection(db, "courses"));
    cachedCourses = courseSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const assignSnap = await getDocs(collection(db, "assignments"));
    cachedAssignments = assignSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    updateStats();
    renderDashboard();
    renderCourses();
    renderAssignments();
    populateCourseDropdown();
    renderGpaCalculator(cachedCourses);
    renderAttendance(cachedCourses);
}

function updateStats() {
    const totalCourses = cachedCourses.length;
    const submittedCount = cachedAssignments.filter(a => Boolean(getUserSubmission(a))).length;
    const pendingAssigns = cachedAssignments.length - submittedCount;

    document.getElementById("statCourses").textContent = totalCourses;
    document.getElementById("statPending").textContent = pendingAssigns;
    document.getElementById("statCompleted").textContent = submittedCount;
}

function getUrgencyInfo(dateStr, isSubmitted) {
    if (isSubmitted) return { cls: "done", label: "✓ Submitted" };
    if (!dateStr) return { cls: "normal", label: "" };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dateStr + "T00:00:00");
    const diff = Math.round((due - today) / (1000 * 60 * 60 * 24));
    if (diff < 0) return { cls: "overdue", label: "! Overdue" };
    if (diff === 0) return { cls: "today", label: "! Due today" };
    if (diff <= 3) return { cls: "soon", label: `◷ Due in ${diff}d` };
    return { cls: "normal", label: due.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) };
}

function renderDashboard() {
    const grid = document.getElementById("dashboardCoursesGrid");
    if (!cachedCourses.length) {
        grid.innerHTML = `<div class="empty-card"><span>📚</span><h3>No courses yet</h3><p>Click <strong>+ Add course</strong> above to populate your Fall 2026 workspace.</p></div>`;
    } else {
        grid.innerHTML = cachedCourses.map(c => {
            const pendingCount = cachedAssignments.filter(a => a.courseId === c.id && !getUserSubmission(a)).length;
            return `
            <div class="course-card">
                <div class="course-card-top">
                    <span class="course-code-pill">${c.code}</span>
                    <span class="due-text ${pendingCount > 0 ? 'has-due' : 'all-clear'}">${pendingCount > 0 ? `${pendingCount} due` : "All clear"}</span>
                </div>
                <h3>${c.name}</h3>
                <p class="course-instructor">Instructor: ${c.instructor}</p>
                <p class="course-desc">${c.description}</p>
                <div class="course-card-footer">
                    <span class="course-tag">${c.tag || "Core • 3.0 Cr"}</span>
                    <button class="open-course-btn" onclick="window.openCourseDrawer('${c.id}')">Open course →</button>
                </div>
            </div>`;
        }).join("");
    }

    const listEl = document.getElementById("upcomingDeadlinesList");
    if (!cachedAssignments.length) {
        listEl.innerHTML = `<div class="empty-mini">No deadlines yet. Click <strong>+ New task</strong> to add one.</div>`;
    } else {
        const sorted = [...cachedAssignments].sort((a, b) => {
            const aDone = Boolean(getUserSubmission(a));
            const bDone = Boolean(getUserSubmission(b));
            if (aDone !== bDone) return aDone ? 1 : -1;
            return (a.deadline || "").localeCompare(b.deadline || "");
        });

        listEl.innerHTML = sorted.slice(0, 6).map(a => {
            const course = cachedCourses.find(c => c.id === a.courseId);
            const isSub = Boolean(getUserSubmission(a));
            const urg = getUrgencyInfo(a.deadline, isSub);
            return `
            <div class="deadline-item" style="cursor:pointer;" onclick="window.openSubmitModal('${a.id}')">
                <div class="deadline-body">
                    <div class="deadline-top">
                        <span class="course-code-pill">${course ? course.code : "TASK"}</span>
                        <span class="urgency-badge ${urg.cls}">${urg.label}</span>
                    </div>
                    <div class="deadline-title ${isSub ? 'done' : ''}">${a.title}</div>
                    <div class="deadline-sub">Due: ${a.deadline || ""}</div>
                </div>
            </div>`;
        }).join("");
    }
}

function renderCourses() {
    const filtered = cachedCourses.filter(c =>
        c.name.toLowerCase().includes(courseSearchQuery) ||
        c.code.toLowerCase().includes(courseSearchQuery) ||
        c.instructor.toLowerCase().includes(courseSearchQuery)
    );

    const container = document.getElementById("coursesContainer");
    if (!filtered.length) {
        container.innerHTML = `<div class="empty-card"><span>📚</span><h3>${courseSearchQuery ? "No Matching Courses" : "No Courses Added Yet"}</h3><p>${courseSearchQuery ? "Try a different keyword." : "Click <strong>+ Add course</strong> to create your first course."}</p></div>`;
        return;
    }

    container.innerHTML = `<div class="grid-cards">${filtered.map(c => {
        const count = cachedAssignments.filter(a => a.courseId === c.id).length;
        return `
        <div class="course-card">
            <div class="course-card-top">
                <span class="course-code-pill">${c.code}</span>
                <span class="due-text">${count} task${count === 1 ? "" : "s"}</span>
            </div>
            <h3>${c.name}</h3>
            <p class="course-instructor">Instructor: ${c.instructor}</p>
            <p class="course-desc">${c.description}</p>
            <div class="course-card-footer">
                <button class="open-course-btn" onclick="window.openCourseDrawer('${c.id}')">Open drawer →</button>
                <div style="display:flex; gap:6px;">
                    <button class="btn-outline-sm" onclick="window.editCourse('${c.id}')">Edit</button>
                    <button class="btn-danger" onclick="window.deleteCourse('${c.id}')">Delete</button>
                </div>
            </div>
        </div>`;
    }).join("")}</div>`;
}

// ===== GCR-Style Assignments View (NO Mark Done / Edit / Delete) =====
function renderAssignments() {
    let list = [...cachedAssignments].sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""));
    list = list.filter(a => {
        const isSub = Boolean(getUserSubmission(a));
        if (currentFilter === "pending") return !isSub;
        if (currentFilter === "completed") return isSub;
        return true;
    });

    const container = document.getElementById("assignmentsContainer");
    if (!list.length) {
        container.innerHTML = `<div class="empty-card"><span>📝</span><h3>No Assignments Found</h3><p>Switch filters or check back later.</p></div>`;
        return;
    }

    container.innerHTML = `<div class="grid-cards">${list.map(a => {
        const course = cachedCourses.find(c => c.id === a.courseId);
        const sub = getUserSubmission(a);
        const isSub = Boolean(sub);
        const pastDue = isDeadlinePassed(a.deadline);
        const urg = getUrgencyInfo(a.deadline, isSub);

        return `
        <div class="lms-card">
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; justify-content:space-between;">
                <span class="course-code-pill">${course ? course.code : "COURSE"}</span>
                <span class="urgency-badge ${urg.cls}">${urg.label || "Assigned"}</span>
            </div>
            <h3>${a.title}</h3>
            <p style="font-size:13px; color:var(--text-muted); margin:6px 0;">${a.description}</p>
            <p style="font-size:12px;">Deadline: <strong>${a.deadline}</strong></p>

            ${a.fileName ? `<div class="file-chip" style="cursor:pointer;" onclick="window.viewAssignmentFile('${a.id}')">📎 Ref: ${a.fileName}</div>` : ""}

            ${isSub ? `
                <div style="margin-top:10px; padding:10px 12px; background:var(--green-soft); border-radius:10px;">
                    <div style="font-size:11.5px; font-weight:700; color:var(--green); margin-bottom:4px;">Your Submission</div>
                    <div style="font-size:12.5px; color:var(--text-main);">📄 ${sub.fileName}</div>
                </div>
            ` : ""}

            <div class="card-actions">
                ${isSub ? `
                    <button class="btn-outline-sm" onclick="window.viewSubmittedFile('${a.id}')">View File</button>
                    ${!pastDue
                        ? `<button class="btn-danger" onclick="window.unsubmitWork('${a.id}')">Unsubmit</button>`
                        : `<span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Deadline passed (Locked)</span>`
                    }
                ` : `
                    <button class="btn-primary" onclick="window.openSubmitModal('${a.id}')">Upload & Submit</button>
                `}
            </div>
        </div>`;
    }).join("")}</div>`;
}

function populateCourseDropdown() {
    document.getElementById("assignCourse").innerHTML = cachedCourses
        .map(c => `<option value="${c.id}">${c.code} - ${c.name}</option>`)
        .join("");
}

// ===== Add/Edit Openers =====
function openNewCourseModal() {
    if (!currentUser) { openModal("authModal"); return; }
    document.getElementById("editCourseId").value = "";
    document.getElementById("courseModalTitle").textContent = "Add New Course";
    document.getElementById("courseSubmitBtn").textContent = "Save Course";
    document.getElementById("courseForm").reset();
    openModal("courseModal");
}
function openNewAssignmentModal(preselectCourseId = "") {
    if (!currentUser) { openModal("authModal"); return; }
    if (!cachedCourses.length) { showToast("Add a course first!", "error"); return; }
    document.getElementById("editAssignId").value = "";
    document.getElementById("assignModalTitle").textContent = "New Task";
    document.getElementById("assignSubmitBtn").textContent = "Post Assignment";
    document.getElementById("assignmentForm").reset();
    document.getElementById("currentFileLabel").textContent = "";
    populateCourseDropdown();
    if (preselectCourseId) document.getElementById("assignCourse").value = preselectCourseId;
    openModal("assignmentModal");
}

document.getElementById("dashAddCourseBtn").addEventListener("click", openNewCourseModal);
document.getElementById("openAddCourseBtn").addEventListener("click", openNewCourseModal);
document.getElementById("dashAddTaskBtn").addEventListener("click", () => openNewAssignmentModal());
document.getElementById("openAddAssignmentBtn").addEventListener("click", () => openNewAssignmentModal());

// Course Save
document.getElementById("courseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("editCourseId").value;
    const payload = {
        name: document.getElementById("courseName").value.trim(),
        code: document.getElementById("courseCode").value.trim().toUpperCase(),
        instructor: document.getElementById("courseInstructor").value.trim(),
        tag: document.getElementById("courseTag").value.trim() || "Core • 3.0 Cr",
        description: document.getElementById("courseDesc").value.trim()
    };

    if (editId) {
        await updateDoc(doc(db, "courses", editId), payload);
        showToast("Course updated!");
    } else {
        await addDoc(collection(db, "courses"), { ...payload, createdBy: currentUser.uid, createdAt: serverTimestamp() });
        showToast("Course added!");
    }
    closeModal("courseModal");
    await loadAllData();
});

// File Reader Helper
function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

// Assignment Post Save
document.getElementById("assignmentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = document.getElementById("assignFile").files[0];

    const payload = {
        courseId: document.getElementById("assignCourse").value,
        title: document.getElementById("assignTitle").value.trim(),
        description: document.getElementById("assignDesc").value.trim(),
        deadline: document.getElementById("assignDeadline").value
    };

    if (file) {
        if (file.size > 700 * 1024) {
            showToast("File must be under 700KB (Firestore limit).", "error");
            return;
        }
        payload.fileName = file.name;
        payload.fileType = file.type || "application/octet-stream";
        payload.fileData = await readFileAsDataURL(file);
    }

    await addDoc(collection(db, "assignments"), {
        ...payload,
        submissions: {},
        createdAt: serverTimestamp()
    });
    showToast("Assignment posted!");
    closeModal("assignmentModal");
    await loadAllData();
});

// ===== GCR Submit & Unsubmit Handlers =====
window.openSubmitModal = (id) => {
    const a = cachedAssignments.find(x => x.id === id);
    if (!a || !currentUser) return;
    document.getElementById("submitAssignId").value = id;
    document.getElementById("submitModalTitle").textContent = a.title;
    document.getElementById("submitModalDesc").textContent = `Deadline: ${a.deadline}`;
    document.getElementById("submitWorkForm").reset();
    openModal("submitWorkModal");
};

document.getElementById("submitWorkForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("submitAssignId").value;
    const file = document.getElementById("studentWorkFile").files[0];
    if (!file || !currentUser) return;

    if (file.size > 700 * 1024) {
        showToast("File must be under 700KB (Firestore limit).", "error");
        return;
    }

    const fileData = await readFileAsDataURL(file);
    const submissionObj = {
        fileName: file.name,
        fileType: file.type || "application/octet-stream",
        fileData,
        submittedAt: new Date().toISOString()
    };

    await updateDoc(doc(db, "assignments", id), {
        [`submissions.${currentUser.uid}`]: submissionObj
    });

    closeModal("submitWorkModal");
    showToast("Assignment submitted!");
    await loadAllData();
});

window.unsubmitWork = async (id) => {
    const a = cachedAssignments.find(x => x.id === id);
    if (!a || !currentUser) return;
    if (isDeadlinePassed(a.deadline)) {
        showToast("Deadline has passed. Cannot unsubmit.", "error");
        return;
    }
    if (!confirm("Unsubmit this assignment? You will need to upload and submit again.")) return;

    const updatedSubs = { ...(a.submissions || {}) };
    delete updatedSubs[currentUser.uid];

    await updateDoc(doc(db, "assignments", id), { submissions: updatedSubs });
    showToast("Assignment unsubmitted");
    await loadAllData();
};

// File Viewers
function previewFileInModal(fileName, fileType, fileData) {
    document.getElementById("fileViewerTitle").textContent = fileName || "Attached File";
    const container = document.getElementById("fileViewerContent");
    const type = fileType || "";
    if (type.startsWith("image/")) {
        container.innerHTML = `<div class="file-preview-box"><img src="${fileData}" alt="${fileName}"></div><div style="margin-top:12px;text-align:right;"><a class="btn-primary" href="${fileData}" download="${fileName}" style="text-decoration:none;display:inline-block;">Download</a></div>`;
    } else if (type === "application/pdf") {
        container.innerHTML = `<div class="file-preview-box"><iframe src="${fileData}"></iframe></div><div style="margin-top:12px;text-align:right;"><a class="btn-primary" href="${fileData}" download="${fileName}" style="text-decoration:none;display:inline-block;">Download PDF</a></div>`;
    } else {
        container.innerHTML = `<p style="font-size:13.5px;color:var(--text-muted);margin:14px 0;">Preview unavailable for this file type.</p><a class="btn-primary" href="${fileData}" download="${fileName}" style="text-decoration:none;display:inline-block;">Download ${fileName}</a>`;
    }
    openModal("fileViewerModal");
}

window.viewAssignmentFile = (id) => {
    const a = cachedAssignments.find(x => x.id === id);
    if (a && a.fileData) previewFileInModal(a.fileName, a.fileType, a.fileData);
};

window.viewSubmittedFile = (id) => {
    const a = cachedAssignments.find(x => x.id === id);
    const sub = a ? getUserSubmission(a) : null;
    if (sub && sub.fileData) previewFileInModal(sub.fileName, sub.fileType, sub.fileData);
};

// Course Edit/Delete
window.editCourse = (id) => {
    const c = cachedCourses.find(x => x.id === id);
    if (!c) return;
    document.getElementById("editCourseId").value = c.id;
    document.getElementById("courseName").value = c.name;
    document.getElementById("courseCode").value = c.code;
    document.getElementById("courseInstructor").value = c.instructor;
    document.getElementById("courseTag").value = c.tag || "";
    document.getElementById("courseDesc").value = c.description;
    document.getElementById("courseModalTitle").textContent = "Edit Course";
    document.getElementById("courseSubmitBtn").textContent = "Update Course";
    openModal("courseModal");
};

window.deleteCourse = async (id) => {
    if (!confirm("Delete this course?")) return;
    await deleteDoc(doc(db, "courses", id));
    showToast("Course deleted", "error");
    await loadAllData();
};

// ===== Live GPA Calculator =====
const GRADE_POINTS = {
    "A": 4.0, "A-": 3.67, "B+": 3.33, "B": 3.0, "B-": 2.67,
    "C+": 2.33, "C": 2.0, "C-": 1.67, "D+": 1.33, "D": 1.0, "F": 0.0
};

function getSavedGpaPrefs() {
    try { return JSON.parse(localStorage.getItem("ituNexusGpaPrefs") || "{}"); }
    catch { return {}; }
}

function calculateLiveGPA() {
    let totalPoints = 0, totalCredits = 0;
    document.querySelectorAll("#gpa-courses-body tr[data-course-id]").forEach(row => {
        const ch = parseFloat(row.querySelector(".gpa-credit-select").value) || 0;
        const gr = row.querySelector(".gpa-grade-select").value;
        const weighted = ch * (GRADE_POINTS[gr] ?? 0);
        row.querySelector(".gpa-points-cell").textContent = weighted.toFixed(2);
        totalPoints += weighted;
        totalCredits += ch;
    });
    document.getElementById("live-gpa-value").textContent = (totalCredits > 0 ? totalPoints / totalCredits : 0).toFixed(2);
    document.getElementById("live-gpa-credits").textContent = `${totalCredits} Credit Hours`;
}

function renderGpaCalculator(coursesList = []) {
    const tbody = document.getElementById("gpa-courses-body");
    if (!coursesList.length) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted);">No courses found. Add a course to calculate GPA.</td></tr>`;
        return;
    }
    const prefs = getSavedGpaPrefs();
    tbody.innerHTML = coursesList.map(c => {
        const id = c.id || c.code;
        const saved = prefs[id] || { credits: 3, grade: "A" };
        return `
        <tr data-course-id="${id}">
            <td><span class="course-code-pill">${c.code}</span></td>
            <td>${c.name}</td>
            <td><select class="gpa-select gpa-credit-select">${[1,2,3,4].map(n => `<option value="${n}" ${Number(saved.credits)===n?'selected':''}>${n} CH</option>`).join("")}</select></td>
            <td><select class="gpa-select gpa-grade-select">${Object.keys(GRADE_POINTS).map(g => `<option value="${g}" ${saved.grade===g?'selected':''}>${g} (${GRADE_POINTS[g].toFixed(2)})</option>`).join("")}</select></td>
            <td class="gpa-points-cell">0.00</td>
        </tr>`;
    }).join("");

    tbody.querySelectorAll(".gpa-select").forEach(sel => {
        sel.addEventListener("change", (e) => {
            const id = e.target.closest("tr").dataset.courseId;
            const field = e.target.classList.contains("gpa-credit-select") ? "credits" : "grade";
            const prefs = getSavedGpaPrefs();
            if (!prefs[id]) prefs[id] = { credits: 3, grade: "A" };
            prefs[id][field] = e.target.value;
            localStorage.setItem("ituNexusGpaPrefs", JSON.stringify(prefs));
            calculateLiveGPA();
            renderAttendance(cachedCourses);
        });
    });
    calculateLiveGPA();
}

// ===== Smart Attendance Tracker (Read-Only Student View from Firestore) =====
function getAllowedAbsences(courseId) {
    const prefs = getSavedGpaPrefs();
    const credits = Number(prefs[courseId]?.credits ?? 3);
    return credits >= 3 ? 7 : 3;
}

async function renderAttendance(coursesList = cachedCourses) {
    const container = document.getElementById("attendanceContainer");
    if (!container) return;

    if (!currentUser) {
        container.innerHTML = `<div class="empty-card"><span>📅</span><h3>Attendance Not Loaded</h3><p>Sign in to view attendance marked by your instructors.</p></div>`;
        return;
    }

    if (!coursesList.length) {
        container.innerHTML = `<div class="empty-card"><span>📅</span><h3>No Courses Found</h3><p>Enrolled courses will appear here with instructor-marked attendance.</p></div>`;
        return;
    }

    let attendanceMap = {};
    try {
        const snap = await getDocs(collection(db, "attendance"));
        snap.docs.forEach(d => {
            const data = d.data();
            if (data.studentId === currentUser.uid) attendanceMap[data.courseId] = data;
        });
    } catch (err) {
        console.error("Attendance fetch error:", err);
    }

    const prefs = getSavedGpaPrefs();

    container.innerHTML = `<div class="attendance-grid">${coursesList.map(c => {
        const id = c.id || c.code;
        const credits = Number(prefs[id]?.credits ?? 3);
        const maxAllowed = getAllowedAbsences(id);
        const rec = attendanceMap[id] || { absents: 0, presents: 0, lastStatus: "Not marked yet", lastDate: "" };
        const used = Number(rec.absents || 0);
        const presents = Number(rec.presents || 0);
        const left = maxAllowed - used;
        const pctUsed = Math.min(100, (used / maxAllowed) * 100);
        const isSafe = left >= 0;
        const cls = isSafe ? "safe" : "danger";

        const statusText = left > 1
            ? `Safe: ${left} absences remaining.`
            : left === 1
                ? `Warning: Only 1 absence remaining!`
                : left === 0
                    ? `Limit reached! No more absences allowed.`
                    : `Short Attendance! ${Math.abs(left)} extra absent(s).`;

        const lastLectureBadge = rec.lastStatus && rec.lastStatus !== "Not marked yet"
            ? `<span class="badge ${rec.lastStatus.toLowerCase() === 'present' ? 'done' : 'overdue'}">Last: ${rec.lastStatus}${rec.lastDate ? ` (${rec.lastDate})` : ""}</span>`
            : `<span class="badge">Not marked yet</span>`;

        return `
        <div class="att-card">
            <div class="att-top">
                <div>
                    <span class="course-code-pill">${c.code} • ${credits} CH</span>
                    <h3 style="margin-top:6px;">${c.name}</h3>
                </div>
                <div class="att-percent ${cls}">${left >= 0 ? left + " left" : "0 left"}</div>
            </div>
            <div style="margin-top:8px;">${lastLectureBadge}</div>
            <div class="att-bar"><div class="att-fill ${cls}" style="width:${pctUsed}%;"></div></div>
            <div class="att-stats">
                <span>Presents: <strong>${presents}</strong></span>
                <span>Absents: <strong>${used}</strong></span>
                <span>Allowed: <strong>${maxAllowed}</strong></span>
            </div>
            <div class="att-status ${cls}">${statusText}</div>
            <p style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Updated by instructor only (Read-only view)</p>
        </div>`;
    }).join("")}</div>`;
}

// ===== Floating Quick-Notes =====
const notesPanel = document.getElementById("notesPanel");
const quickNotesInput = document.getElementById("quickNotesInput");
const notesStatus = document.getElementById("notesStatus");
const NOTES_KEY = "ituNexusQuickNotes";

quickNotesInput.value = localStorage.getItem(NOTES_KEY) || "";
let noteTimer;
quickNotesInput.addEventListener("input", () => {
    notesStatus.textContent = "Saving...";
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
        localStorage.setItem(NOTES_KEY, quickNotesInput.value);
        notesStatus.textContent = "Auto-saved ✓";
    }, 300);
});
document.getElementById("notesFabBtn").addEventListener("click", () => notesPanel.classList.toggle("open"));
document.getElementById("closeNotesBtn").addEventListener("click", () => notesPanel.classList.remove("open"));
document.getElementById("clearNotesBtn").addEventListener("click", () => {
    if (quickNotesInput.value.trim() && confirm("Clear all quick notes?")) {
        quickNotesInput.value = "";
        localStorage.removeItem(NOTES_KEY);
        notesStatus.textContent = "Cleared";
    }
});