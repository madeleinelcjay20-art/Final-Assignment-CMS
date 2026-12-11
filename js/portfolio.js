import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getDatabase, onValue, ref } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (selector) => document.querySelector(selector);
const categoryFilter = $("#categoryFilter");
const portfolioGrid = $("#portfolioGrid");
const imageViewerDialog = $("#imageViewerDialog");
const fullSizeImage = $("#fullSizeImage");

let categories = {};
let projects = {};

function toRecords(value) {
  return value && typeof value === "object" ? value : {};
}

function categoryName(id) {
  const name = categories[id]?.name;
  return typeof name === "string" ? name : "Uncategorized";
}

function categoryPageContent(id, name) {
  const normalized = `${id} ${name}`.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (normalized.includes("digital design")) {
    return {
      title: "Digital Designs",
      description: "Here are my digital designs! They include ads, annual report designs, and more."
    };
  }
  if (normalized.includes("painting")) {
    return {
      title: "Paintings",
      description: "Welcome to my paintings! In my spare time, I enjoy working with watercolours, acrylics, and oils."
    };
  }
  return {
    title: name,
    description: `Projects in the ${name} category.`
  };
}

function safeImageUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (typeof value !== "string" || !value) return "";
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(parsed);
}

function updateCategoryFilter() {
  const selectedCategory = categoryFilter.value;
  const placeholder = new Option("Choose category", "");
  placeholder.disabled = true;
  categoryFilter.replaceChildren(placeholder, new Option("All projects", "all"));

  const entries = Object.entries(categories)
    .sort(([, first], [, second]) => String(first?.name || "").localeCompare(String(second?.name || "")));
  for (const [id, category] of entries) {
    const name = typeof category?.name === "string" ? category.name : "Untitled category";
    categoryFilter.add(new Option(name, id));
  }

  if (selectedCategory === "" || selectedCategory === "all" || categories[selectedCategory]) {
    categoryFilter.value = selectedCategory;
  }
}

function renderPortfolio() {
  const selectedCategory = categoryFilter.value || "all";
  const entries = Object.entries(projects)
    .filter(([, project]) => project && (selectedCategory === "all" || project.categoryId === selectedCategory))
    .sort(([, first], [, second]) => String(second.date || "").localeCompare(String(first.date || "")));
  const selectedName = selectedCategory === "all" ? "" : categoryName(selectedCategory);
  const pageContent = selectedName
    ? categoryPageContent(selectedCategory, selectedName)
    : {
      title: "Welcome!",
      description: "Feel free to take a look around. I’ve included both digital designs and paintings in this portfolio. If you’d like to browse my work by category, feel free to use the drop down menu above."
    };

  $("#categoryTitle").textContent = pageContent.title;
  $("#categoryDescription").textContent = pageContent.description;
  $("#portfolioEmpty").hidden = entries.length > 0;
  portfolioGrid.hidden = entries.length === 0;
  $("#emptyTitle").textContent = selectedName ? `No projects in ${selectedName} yet` : "No projects yet";
  $("#emptyDescription").textContent = selectedName
    ? "New projects in this category will appear here."
    : "Projects will appear here when they are published.";
  portfolioGrid.replaceChildren();

  for (const [, project] of entries) {
    const card = document.createElement("article");
    card.className = "portfolio-card";
    const imageUrl = safeImageUrl(project.imageUrl);
    const projectName = typeof project.name === "string" ? project.name : "Untitled project";

    if (imageUrl) {
      const imageButton = document.createElement("button");
      imageButton.className = "portfolio-image-button";
      imageButton.type = "button";
      imageButton.setAttribute("aria-label", `View full-size image: ${projectName}`);
      imageButton.title = "View full-size image";

      const image = document.createElement("img");
      image.className = "portfolio-image";
      image.src = imageUrl;
      image.alt = `${projectName} project image`;
      image.loading = "lazy";
      imageButton.append(image);
      imageButton.addEventListener("click", () => openImageViewer(imageUrl, image.alt));
      card.append(imageButton);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "portfolio-image-placeholder";
      placeholder.textContent = "Image unavailable";
      card.append(placeholder);
    }

    const details = document.createElement("div");
    details.className = "portfolio-card-body";
    const title = document.createElement("h2");
    title.className = "portfolio-project-name";
    title.textContent = projectName;
    const metadata = document.createElement("div");
    metadata.className = "portfolio-project-meta";
    const category = document.createElement("span");
    category.className = "portfolio-project-category";
    category.textContent = categoryName(project.categoryId);
    metadata.append(category);
    const formattedDate = formatDate(project.date);
    if (formattedDate) {
      const date = document.createElement("time");
      date.textContent = formattedDate;
      date.dateTime = project.date;
      metadata.append(date);
    }
    details.append(title, metadata);
    card.append(details);
    portfolioGrid.append(card);
  }
}

function openImageViewer(url, alt) {
  const safeUrl = safeImageUrl(url);
  if (!safeUrl) return;
  fullSizeImage.src = safeUrl;
  fullSizeImage.alt = alt;
  imageViewerDialog.showModal();
}

function showPortfolioError(error) {
  console.error("Could not load portfolio data:", error);
  const status = $("#portfolioStatus");
  status.textContent = "Portfolio data could not be loaded. Please try again later.";
  status.hidden = false;
}

$("#currentYear").textContent = String(new Date().getFullYear());
categoryFilter.addEventListener("change", renderPortfolio);
$("#closeImageViewer").addEventListener("click", () => imageViewerDialog.close());
imageViewerDialog.addEventListener("click", (event) => {
  if (event.target === imageViewerDialog) imageViewerDialog.close();
});
imageViewerDialog.addEventListener("close", () => {
  fullSizeImage.removeAttribute("src");
  fullSizeImage.alt = "";
});

const isFirebaseConfigured = Object.values(firebaseConfig).every(
  (value) => typeof value === "string" && value.trim().length > 0
);

if (!isFirebaseConfigured) {
  const status = $("#portfolioStatus");
  status.textContent = "Portfolio data is not configured yet.";
  status.hidden = false;
} else {
  const app = initializeApp(firebaseConfig);
  const database = getDatabase(app);

  onValue(ref(database, "categories"), (snapshot) => {
    categories = toRecords(snapshot.val());
    updateCategoryFilter();
    renderPortfolio();
  }, showPortfolioError);

  onValue(ref(database, "projects"), (snapshot) => {
    projects = toRecords(snapshot.val());
    renderPortfolio();
  }, showPortfolioError);
}
