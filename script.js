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

// Elements
const portalBtn = document.getElementById("portalBtn");
const portalBtnText = document.getElementById("portalBtnText");
const openAddCourseBtn = document.getElementById("openAddCourseBtn");
const openAddAssignmentBtn = document.getElementById("openAddAssignmentBtn");
const coursesContainer = document.getElementById("coursesContainer");
const assignmentsContainer = document.getElementById("assignmentsContainer");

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

// Portal button: Login if logged out, Logout if logged in
portalBtn.addEventListener("click", async () => {
    if (currentUser) {
        if (confirm(`Logged in as ${currentUser.email}\nDo you want to Log Out?`)) {
            await signOut(auth);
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
        } else {
            await signInWithEmailAndPassword(auth, email, password);
        }
        closeModal("authModal");
        document.getElementById("authForm").reset();
    } catch (err) {
        errEl.textContent = err.message.replace("Firebase: ", "");
    }
});

// Watch Auth State
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
        portalBtnText.textContent = `Logout (${user.email.split("@")[0]})`;
        openAddCourseBtn.style.display = "inline-block";
        openAddAssignmentBtn.style.display = "inline-block";
        await loadAllData();
    } else {
        portalBtnText.textContent = "Student Portal";
        openAddCourseBtn.style.display = "none";
        openAddAssignmentBtn.style.display = "none";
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
    }
});

// Load Courses & Assignments from Firestore
async function loadAllData() {
    const courseSnap = await getDocs(collection(db, "courses"));
    cachedCourses = courseSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const assignSnap = await getDocs(collection(db, "assignments"));
    cachedAssignments = assignSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    renderCourses();
    renderAssignments();
    populateCourseDropdown();
}

function renderCourses() {
    if (cachedCourses.length === 0) {
        coursesContainer.innerHTML = `
            <div class="empty-card">
                <span>📚</span>
                <h3>No Courses Added Yet</h3>
                <p>Click <strong>+ Add Course</strong> to create your first ITU course.</p>
            </div>`;
        return;
    }

    coursesContainer.innerHTML = `<div class="grid-cards">${cachedCourses.map(c => `
        <div class="lms-card">
            <span class="badge">${c.code}</span>
            <h3>${c.name}</h3>
            <p style="font-size:13px;color:#555;margin:4px 0;">Instructor: <strong>${c.instructor}</strong></p>
            <p style="font-size:13px;color:#666;margin-top:8px;">${c.description}</p>
            <div class="card-actions">
                <button class="btn-outline" onclick="window.viewCourseDetails('${c.id}')">View Details</button>
                <button class="btn-danger" onclick="window.deleteCourse('${c.id}')">Delete</button>
            </div>
        </div>
    `).join("")}</div>`;
}

function renderAssignments() {
    if (cachedAssignments.length === 0) {
        assignmentsContainer.innerHTML = `
            <div class="empty-card">
                <span>📝</span>
                <h3>No Assignments Yet</h3>
                <p>Click <strong>+ Add Assignment</strong> to create an assignment for a course.</p>
            </div>`;
        return;
    }

    assignmentsContainer.innerHTML = `<div class="grid-cards">${cachedAssignments.map(a => {
        const course = cachedCourses.find(c => c.id === a.courseId);
        const completedBy = a.completedBy || [];
        const isDone = currentUser && completedBy.includes(currentUser.uid);

        return `
        <div class="lms-card">
            <span class="badge ${isDone ? "done" : "pending"}">${isDone ? "Completed" : "Pending"}</span>
            <span class="badge" style="margin-left:6px;">${course ? course.code : "Course"}</span>
            <h3>${a.title}</h3>
            <p style="font-size:13px;color:#666;margin:6px 0;">${a.description}</p>
            <p style="font-size:12px;color:#444;">Deadline: <strong>${a.deadline}</strong></p>
            <div class="card-actions">
                <button class="${isDone ? "btn-outline" : "btn-primary"}" onclick="window.toggleComplete('${a.id}', ${isDone})">
                    ${isDone ? "Mark Pending" : "Mark Completed"}
                </button>
                <button class="btn-danger" onclick="window.deleteAssignment('${a.id}')">Delete</button>
            </div>
        </div>`;
    }).join("")}</div>`;
}

function populateCourseDropdown() {
    const sel = document.getElementById("assignCourse");
    sel.innerHTML = cachedCourses.map(c => `<option value="${c.id}">${c.code} - ${c.name}</option>`).join("");
}

// Open Add Course / Assignment modals
openAddCourseBtn.addEventListener("click", () => openModal("courseModal"));
openAddAssignmentBtn.addEventListener("click", () => {
    if (cachedCourses.length === 0) {
        alert("Pehle kam az kam ek Course add karo!");
        return;
    }
    populateCourseDropdown();
    openModal("assignmentModal");
});

// Save Course
document.getElementById("courseForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await addDoc(collection(db, "courses"), {
        name: document.getElementById("courseName").value.trim(),
        code: document.getElementById("courseCode").value.trim(),
        instructor: document.getElementById("courseInstructor").value.trim(),
        description: document.getElementById("courseDesc").value.trim(),
        createdBy: currentUser.uid,
        createdAt: serverTimestamp()
    });
    document.getElementById("courseForm").reset();
    closeModal("courseModal");
    await loadAllData();
});

// Save Assignment
document.getElementById("assignmentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await addDoc(collection(db, "assignments"), {
        courseId: document.getElementById("assignCourse").value,
        title: document.getElementById("assignTitle").value.trim(),
        description: document.getElementById("assignDesc").value.trim(),
        deadline: document.getElementById("assignDeadline").value,
        completedBy: [],
        createdAt: serverTimestamp()
    });
    document.getElementById("assignmentForm").reset();
    closeModal("assignmentModal");
    await loadAllData();
});

// Global actions for inline buttons
window.viewCourseDetails = (courseId) => {
    const c = cachedCourses.find(x => x.id === courseId);
    if (!c) return;
    const courseAssigns = cachedAssignments.filter(a => a.courseId === courseId);

    document.getElementById("courseDetailsContent").innerHTML = `
        <span class="badge">${c.code}</span>
        <h2 style="margin:8px 0 4px;">${c.name}</h2>
        <p style="font-size:13px;color:#555;margin-bottom:10px;">Instructor: <strong>${c.instructor}</strong></p>
        <p style="font-size:14px;color:#333;margin-bottom:18px;">${c.description}</p>
        <hr style="border:none;border-top:1px solid #eee;margin:14px 0;">
        <h3>Course Assignments (${courseAssigns.length})</h3>
        ${courseAssigns.length === 0
            ? `<p style="font-size:13px;color:#666;margin-top:8px;">No assignments for this course yet.</p>`
            : courseAssigns.map(a => `
                <div style="background:#f7f7fb;padding:10px 12px;border-radius:8px;margin-top:10px;">
                    <strong>${a.title}</strong> <span style="font-size:12px;color:#666;">(Due: ${a.deadline})</span>
                    <p style="font-size:13px;color:#555;margin-top:4px;">${a.description}</p>
                </div>`).join("")}
    `;
    openModal("courseDetailsModal");
};

window.toggleComplete = async (assignId, currentlyDone) => {
    const a = cachedAssignments.find(x => x.id === assignId);
    if (!a) return;
    let completedBy = [...(a.completedBy || [])];
    if (currentlyDone) {
        completedBy = completedBy.filter(uid => uid !== currentUser.uid);
    } else if (!completedBy.includes(currentUser.uid)) {
        completedBy.push(currentUser.uid);
    }
    await updateDoc(doc(db, "assignments", assignId), { completedBy });
    await loadAllData();
};

window.deleteCourse = async (courseId) => {
    if (!confirm("Delete this course?")) return;
    await deleteDoc(doc(db, "courses", courseId));
    await loadAllData();
};

window.deleteAssignment = async (assignId) => {
    if (!confirm("Delete this assignment?")) return;
    await deleteDoc(doc(db, "assignments", assignId));
    await loadAllData();
};