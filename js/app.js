import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getDatabase,
  onValue,
  ref,
  push,
  set,
  update,
  remove
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (selector) => document.querySelector(selector);
const loginView = $("#loginView");
const appView = $("#appView");
const loginForm = $("#loginForm");
const setupNotice = $("#setupNotice");
const statusMessage = $("#statusMessage");
const categoryList = $("#categoryList");
const projectList = $("#projectList");
const projectDialog = $("#projectDialog");
const projectForm = $("#projectForm");
const projectImage = $("#projectImage");
const imagePreview = $("#imagePreview");
const imageViewerDialog = $("#imageViewerDialog");
const fullSizeImage = $("#fullSizeImage");
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const starterCategories = {
  digital_design: { name: "Digital Design", slug: "digital_design" },
  paintings: { name: "Paintings", slug: "paintings" }
};

let auth;
let database;
let storage;
let categories = {};
let projects = {};
let stopCategories;
let stopProjects;
let noticeTimer;
let localPreviewUrl = "";

const isFirebaseConfigured = Object.values(firebaseConfig).every(
  (value) => typeof value === "string" && value.trim().length > 0
);

function showStatus(message, type = "success", timeout = 5000) {
  window.clearTimeout(noticeTimer);
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${type}`;
  statusMessage.hidden = false;
  if (timeout) {
    noticeTimer = window.setTimeout(() => {
      statusMessage.hidden = true;
    }, timeout);
  }
}

function errorMessage(error) {
  const knownMessages = {
    "auth/invalid-credential": "That email and password combination was not recognized.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/too-many-requests": "Too many sign-in attempts. Please wait and try again.",
    "auth/network-request-failed": "Network error. Check your connection and try again.",
    "storage/unauthorized": "Firebase Storage rules do not allow this action.",
    "database/permission-denied": "Realtime Database rules do not allow this action."
  };
  return knownMessages[error?.code] || error?.message || "Something went wrong. Please try again.";
}

function toRecords(value) {
  return value && typeof value === "object" ? value : {};
}

function categoryName(id) {
  return typeof categories[id]?.name === "string" ? categories[id].name : "Uncategorized";
}

function safeImageUrl(value, allowLocalBlob = false) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" || (allowLocalBlob && url.protocol === "blob:")
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function openImageViewer(url, alt) {
  const safeUrl = safeImageUrl(url, true);
  if (!safeUrl) return;
  fullSizeImage.src = safeUrl;
  fullSizeImage.alt = alt;
  imageViewerDialog.showModal();
}

function createImageButton(url, alt, imageClass, buttonClass) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = buttonClass;
  button.setAttribute("aria-label", `View full-size image: ${alt}`);
  button.title = "View full-size image";

  const image = document.createElement("img");
  image.className = imageClass;
  image.src = url;
  image.alt = alt;
  image.loading = "lazy";
  button.append(image);
  button.addEventListener("click", () => openImageViewer(url, alt));
  return button;
}

function updateCategorySelects() {
  const projectCategorySelect = $("#projectCategory");
  const categoryFilter = $("#categoryFilter");
  const selectedProjectCategory = projectCategorySelect.value;
  const selectedFilter = categoryFilter.value;

  projectCategorySelect.replaceChildren(new Option("Choose a category", ""));
  const categoryPlaceholder = new Option("Choose category", "");
  categoryPlaceholder.disabled = true;
  categoryFilter.replaceChildren(categoryPlaceholder, new Option("All projects", "all"));
  for (const [id] of Object.entries(categories)) {
    const projectOption = new Option(categoryName(id), id);
    const filterOption = new Option(categoryName(id), id);
    projectCategorySelect.add(projectOption);
    categoryFilter.add(filterOption);
  }

  if (categories[selectedProjectCategory]) projectCategorySelect.value = selectedProjectCategory;
  if (selectedFilter === "" || selectedFilter === "all" || categories[selectedFilter]) {
    categoryFilter.value = selectedFilter;
  }
}

function renderCategories() {
  const entries = Object.entries(categories)
    .sort(([, first], [, second]) => categoryNameFrom(first).localeCompare(categoryNameFrom(second)));

  $("#categoryCount").textContent = String(entries.length);
  $("#emptyCategories").hidden = entries.length > 0;
  $("#categoryList").hidden = entries.length === 0;
  categoryList.replaceChildren();

  for (const [id, category] of entries) {
    const inUse = Object.values(projects).some((project) => project?.categoryId === id);
    const item = document.createElement("li");
    item.className = "category-item";

    const name = document.createElement("span");
    name.className = "category-name";
    name.textContent = categoryNameFrom(category);
    item.append(name);

    const controls = document.createElement("div");
    controls.className = "category-controls";
    const edit = document.createElement("button");
    edit.className = "icon-button";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Rename ${categoryNameFrom(category)}`);
    edit.addEventListener("click", () => beginCategoryEdit(id, categoryNameFrom(category)));

    const deleteButton = document.createElement("button");
    deleteButton.className = "icon-button icon-danger";
    deleteButton.type = "button";
    deleteButton.textContent = "Remove";
    deleteButton.disabled = inUse;
    deleteButton.title = inUse ? "Move or remove projects in this category first" : "Remove category";
    deleteButton.setAttribute("aria-label", `Remove ${categoryNameFrom(category)}`);
    deleteButton.addEventListener("click", () => deleteCategory(id));
    controls.append(edit, deleteButton);
    item.append(controls);
    categoryList.append(item);
  }

  updateCategorySelects();
}

function categoryNameFrom(category) {
  return typeof category?.name === "string" ? category.name : "Untitled category";
}

function renderProjects() {
  const filterId = $("#categoryFilter").value || "all";
  const entries = Object.entries(projects)
    .filter(([, project]) => project && (filterId === "all" || project.categoryId === filterId))
    .sort(([, first], [, second]) => String(second.date || "").localeCompare(String(first.date || "")));

  const selectedCategory = filterId === "all" ? "" : categoryName(filterId);
  $("#pageTitleText").textContent = selectedCategory || "All projects";
  $("#pageDescription").textContent = selectedCategory
    ? `Projects in the ${selectedCategory} category.`
    : "All projects in your portfolio.";
  $("#projectCount").textContent = String(entries.length);
  $("#emptyProjectsTitle").textContent = selectedCategory
    ? `No projects in ${selectedCategory} yet`
    : "No projects yet";
  $("#emptyProjectsDescription").textContent = selectedCategory
    ? `Add a project to the ${selectedCategory} category to see it here.`
    : "Add a project with an image, date, and category to get started.";
  $("#emptyProjects").hidden = entries.length > 0;
  projectList.hidden = entries.length === 0;
  projectList.replaceChildren();

  for (const [id, project] of entries) {
    const card = document.createElement("article");
    card.className = "project-card";

    const imageUrl = safeImageUrl(project.imageUrl);
    if (imageUrl) {
      card.append(createImageButton(
        imageUrl,
        `${project.name || "Project"} preview`,
        "project-image",
        "project-image-button"
      ));
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "project-image project-image-placeholder";
      placeholder.textContent = "No image";
      card.append(placeholder);
    }

    const content = document.createElement("div");
    content.className = "project-card-content";
    const metadata = document.createElement("div");
    metadata.className = "project-meta";
    const category = document.createElement("span");
    category.className = "project-category";
    category.textContent = categoryName(project.categoryId);
    const date = document.createElement("time");
    date.textContent = formatDate(project.date);
    if (typeof project.date === "string" && project.date) date.dateTime = project.date;
    metadata.append(category, date);
    const title = document.createElement("h3");
    title.textContent = typeof project.name === "string" ? project.name : "Untitled project";
    content.append(metadata, title);

    const actions = document.createElement("div");
    actions.className = "project-actions";
    const edit = document.createElement("button");
    edit.className = "button button-outline button-small";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => beginProjectEdit(id, project));
    const deleteButton = document.createElement("button");
    deleteButton.className = "button button-quiet button-small";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => deleteProject(id, project));
    actions.append(edit, deleteButton);

    card.append(content, actions);
    projectList.append(card);
  }
}

function formatDate(value) {
  if (typeof value !== "string" || !value) return "No date";
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(parsed);
}

function beginCategoryEdit(id, name) {
  $("#categoryId").value = id;
  $("#categoryName").value = name;
  $("#categorySubmit").textContent = "Save changes";
  $("#cancelCategoryEdit").hidden = false;
  $("#categoryName").focus();
}

function resetCategoryForm() {
  $("#categoryForm").reset();
  $("#categoryId").value = "";
  $("#categorySubmit").textContent = "Add category";
  $("#cancelCategoryEdit").hidden = true;
}

function beginProjectEdit(id, project) {
  projectForm.reset();
  $("#projectId").value = id;
  $("#projectName").value = typeof project.name === "string" ? project.name : "";
  $("#projectDate").value = typeof project.date === "string" ? project.date : "";
  $("#projectCategory").value = project.categoryId || "";
  $("#projectDialogTitle").textContent = "Edit project";
  $("#saveProjectButton").textContent = "Save changes";
  projectImage.required = false;
  renderImagePreview(project.imageUrl);
  projectDialog.showModal();
}

function beginNewProject() {
  if (Object.keys(categories).length === 0) {
    showStatus("Add a category before creating a project.", "error");
    return;
  }
  projectForm.reset();
  $("#projectId").value = "";
  $("#projectDialogTitle").textContent = "New project";
  $("#saveProjectButton").textContent = "Save project";
  projectImage.required = true;
  renderImagePreview("");
  const selectedCategory = $("#categoryFilter").value;
  if (selectedCategory !== "all" && categories[selectedCategory]) {
    $("#projectCategory").value = selectedCategory;
  }
  const today = new Date();
  $("#projectDate").value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  projectDialog.showModal();
}

function renderImagePreview(url, isLocalFile = false) {
  if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
  localPreviewUrl = isLocalFile ? url : "";
  imagePreview.replaceChildren();
  const safeUrl = safeImageUrl(url, isLocalFile);
  if (safeUrl) {
    imagePreview.append(createImageButton(
      safeUrl,
      "Current project image",
      "image-preview-image",
      "image-preview-button"
    ));
    imagePreview.hidden = false;
  } else {
    imagePreview.hidden = true;
  }
}

async function deleteCategory(id) {
  if (Object.values(projects).some((project) => project?.categoryId === id)) {
    showStatus("Move or remove this category's projects before deleting it.", "error");
    return;
  }
  if (!window.confirm(`Remove "${categoryName(id)}"?`)) return;
  try {
    await remove(ref(database, `categories/${id}`));
    showStatus("Category removed.");
  } catch (error) {
    console.error("Could not remove category:", error);
    showStatus(errorMessage(error), "error");
  }
}

async function deleteProject(id, project) {
  if (!window.confirm(`Delete "${project.name || "this project"}"? This cannot be undone.`)) return;
  try {
    await remove(ref(database, `projects/${id}`));
  } catch (error) {
    console.error("Could not remove project:", error);
    showStatus(errorMessage(error), "error");
    return;
  }

  if (typeof project.storagePath === "string" && project.storagePath) {
    try {
      await deleteObject(storageRef(storage, project.storagePath));
    } catch (error) {
      console.error("Project was removed, but its image could not be deleted:", error);
      showStatus("Project removed, but its stored image could not be deleted. Check Firebase Storage rules.", "error", 0);
      return;
    }
  }
  showStatus("Project removed.");
}

async function handleProjectSubmit(event) {
  event.preventDefault();
  const projectId = $("#projectId").value;
  const existing = projectId ? projects[projectId] : null;
  const imageFile = projectImage.files?.[0];

  if (!categories[$("#projectCategory").value]) {
    showStatus("Choose a category that exists before saving.", "error");
    return;
  }
  if (imageFile && (!imageFile.type.startsWith("image/") || imageFile.size > MAX_IMAGE_SIZE)) {
    showStatus("Choose an image file smaller than 10 MB.", "error");
    return;
  }

  const id = projectId || push(ref(database, "projects")).key;
  if (!id) {
    showStatus("Could not create a project ID. Please try again.", "error");
    return;
  }

  const button = $("#saveProjectButton");
  button.disabled = true;
  button.textContent = "Saving…";
  let uploadedPath = "";
  let nextProject;
  try {
    nextProject = {
      name: $("#projectName").value.trim(),
      date: $("#projectDate").value,
      categoryId: $("#projectCategory").value,
      imageUrl: existing?.imageUrl || "",
      storagePath: existing?.storagePath || "",
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now()
    };

    if (imageFile) {
      const safeFileName = imageFile.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      uploadedPath = `portfolio/${id}/${Date.now()}-${safeFileName}`;
      const imageRef = storageRef(storage, uploadedPath);
      await uploadBytes(imageRef, imageFile, { contentType: imageFile.type });
      nextProject.imageUrl = await getDownloadURL(imageRef);
      nextProject.storagePath = uploadedPath;
    }

    if (projectId) {
      await update(ref(database, `projects/${id}`), nextProject);
    } else {
      await set(ref(database, `projects/${id}`), nextProject);
    }
  } catch (error) {
    console.error("Could not save project:", error);
    if (uploadedPath) {
      try {
        await deleteObject(storageRef(storage, uploadedPath));
      } catch (cleanupError) {
        console.error("Could not clean up an image after the project save failed:", cleanupError);
        showStatus(`${errorMessage(error)} The newly uploaded image also needs manual cleanup in Firebase Storage.`, "error", 0);
        button.disabled = false;
        button.textContent = projectId ? "Save changes" : "Save project";
        return;
      }
    }
    showStatus(errorMessage(error), "error");
    button.disabled = false;
    button.textContent = projectId ? "Save changes" : "Save project";
    return;
  }

  const previousStoragePath = existing?.storagePath;
  projectDialog.close();
  projectForm.reset();
  renderImagePreview("");
  button.disabled = false;

  if (uploadedPath && previousStoragePath && previousStoragePath !== uploadedPath) {
    try {
      await deleteObject(storageRef(storage, previousStoragePath));
    } catch (error) {
      console.error("Project saved, but its previous image could not be deleted:", error);
      showStatus("Project saved, but its previous image could not be deleted. Check Firebase Storage rules.", "error", 0);
      return;
    }
  }
  showStatus(projectId ? "Project updated." : "Project added.");
}

function watchData() {
  stopCategories?.();
  stopProjects?.();
  stopCategories = onValue(
    ref(database, "categories"),
    (snapshot) => {
      categories = toRecords(snapshot.val());
      renderCategories();
      renderProjects();
    },
    (error) => {
      console.error("Could not load categories:", error);
      showStatus(`Could not load categories: ${errorMessage(error)}`, "error", 0);
    }
  );
  stopProjects = onValue(
    ref(database, "projects"),
    (snapshot) => {
      projects = toRecords(snapshot.val());
      renderCategories();
      renderProjects();
    },
    (error) => {
      console.error("Could not load projects:", error);
      showStatus(`Could not load projects: ${errorMessage(error)}`, "error", 0);
    }
  );
}

function stopWatchingData() {
  stopCategories?.();
  stopProjects?.();
  stopCategories = undefined;
  stopProjects = undefined;
}

function setSignedInView(user) {
  loginView.hidden = Boolean(user);
  appView.hidden = !user;
  if (user) {
    watchData();
  } else {
    stopWatchingData();
    categories = {};
    projects = {};
    categoryList.replaceChildren();
    projectList.replaceChildren();
    renderCategories();
    renderProjects();
  }
}

if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  database = getDatabase(app);
  storage = getStorage(app);

  onAuthStateChanged(auth, (user) => {
    setSignedInView(user);
  }, (error) => {
    console.error("Could not check authentication state:", error);
    showStatus(errorMessage(error), "error", 0);
  });
} else {
  const missingDatabaseUrl = !firebaseConfig.databaseURL?.trim();
  setupNotice.textContent = missingDatabaseUrl
    ? "Create a Realtime Database in the Firebase console, then copy its URL into databaseURL in js/firebase-config.js. Database URLs vary by region."
    : "Add your Firebase web app settings to js/firebase-config.js to enable sign-in.";
  setupNotice.hidden = false;
  loginForm.querySelector("button[type=submit]").disabled = true;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!auth) return;
  const button = loginForm.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    await signInWithEmailAndPassword(auth, $("#loginEmail").value.trim(), $("#loginPassword").value);
  } catch (error) {
    console.error("Sign-in failed:", error);
    setupNotice.textContent = errorMessage(error);
    setupNotice.hidden = false;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Sign in <span aria-hidden="true">→</span>';
  }
});

$("#signOutButton").addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Sign-out failed:", error);
    showStatus(errorMessage(error), "error");
  }
});

$("#categoryForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = $("#categoryId").value;
  const name = $("#categoryName").value.trim();
  if (!name) return;
  const duplicate = Object.entries(categories).some(
    ([categoryId, category]) => categoryId !== id && categoryNameFrom(category).toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    showStatus("A category with that name already exists.", "error");
    return;
  }

  try {
    if (id) {
      await update(ref(database, `categories/${id}`), { name, updatedAt: Date.now() });
      showStatus("Category updated.");
    } else {
      const categoryRef = push(ref(database, "categories"));
      await set(categoryRef, { name, createdAt: Date.now() });
      showStatus("Category added.");
    }
    resetCategoryForm();
  } catch (error) {
    console.error("Could not save category:", error);
    showStatus(errorMessage(error), "error");
  }
});

$("#cancelCategoryEdit").addEventListener("click", resetCategoryForm);
$("#addStarterCategories").addEventListener("click", async () => {
  if (Object.keys(categories).length > 0) return;
  try {
    await update(ref(database, "categories"), starterCategories);
    showStatus("Digital Design and Paintings categories added.");
  } catch (error) {
    console.error("Could not add starter categories:", error);
    showStatus(errorMessage(error), "error");
  }
});

$("#newProjectButton").addEventListener("click", beginNewProject);
document.querySelectorAll("[data-open-project-form]").forEach((button) => {
  button.addEventListener("click", beginNewProject);
});
projectForm.addEventListener("submit", handleProjectSubmit);
$("#categoryFilter").addEventListener("change", renderProjects);
$("#closeProjectDialog").addEventListener("click", () => projectDialog.close());
$("#cancelProjectDialog").addEventListener("click", () => projectDialog.close());
projectDialog.addEventListener("close", () => {
  projectForm.reset();
  renderImagePreview("");
});
$("#closeImageViewer").addEventListener("click", () => imageViewerDialog.close());
imageViewerDialog.addEventListener("click", (event) => {
  if (event.target === imageViewerDialog) imageViewerDialog.close();
});
imageViewerDialog.addEventListener("close", () => {
  fullSizeImage.removeAttribute("src");
  fullSizeImage.alt = "";
});
projectImage.addEventListener("change", () => {
  const file = projectImage.files?.[0];
  if (file) renderImagePreview(URL.createObjectURL(file), true);
});
