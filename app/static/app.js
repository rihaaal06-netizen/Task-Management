const API = "/api/tasks";
const STATUSES = ["todo", "in_progress", "done"];

const els = {
  board: document.getElementById("board"),
  dialog: document.getElementById("task-dialog"),
  form: document.getElementById("task-form"),
  dialogTitle: document.getElementById("dialog-title"),
  id: document.getElementById("task-id"),
  title: document.getElementById("title"),
  description: document.getElementById("description"),
  status: document.getElementById("status"),
  priority: document.getElementById("priority"),
  dueDate: document.getElementById("due-date"),
  formError: document.getElementById("form-error"),
  search: document.getElementById("search"),
  priorityFilter: document.getElementById("priority-filter"),
  newBtn: document.getElementById("new-task-btn"),
  cancelBtn: document.getElementById("cancel-btn"),
  summary: document.getElementById("summary"),
  toast: document.getElementById("toast"),
};

let tasks = [];

/* ---------------- helpers ---------------- */

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function showToast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle("error", isError);
  els.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => els.toast.classList.remove("show"), 2400);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") detail = data.detail;
      else if (Array.isArray(data.detail)) detail = data.detail.map((d) => d.msg).join(", ");
    } catch { /* non-JSON error body */ }
    throw new Error(detail);
  }
  return res.status === 204 ? null : res.json();
}

/* ---------------- fetching ---------------- */

async function loadTasks() {
  const params = new URLSearchParams();
  const q = els.search.value.trim();
  const priority = els.priorityFilter.value;
  if (q) params.set("q", q);
  if (priority) params.set("priority", priority);

  try {
    const query = params.toString();
    tasks = await api(query ? `${API}?${query}` : API);
    render();
  } catch (err) {
    showToast(err.message, true);
  }
}

/* ---------------- rendering ---------------- */

function taskCard(task) {
  const overdue =
    task.due_date &&
    task.status !== "done" &&
    new Date(`${task.due_date}T23:59:59`) < new Date();

  const due = task.due_date
    ? `<span class="tag ${overdue ? "overdue" : ""}">Due ${new Date(
        `${task.due_date}T00:00:00`
      ).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>`
    : "";

  return `
    <article class="card" draggable="true" data-id="${task.id}" data-priority="${task.priority}">
      <div class="card-top">
        <div>
          <h3>${escapeHtml(task.title)}</h3>
        </div>
        <div class="card-actions">
          <button class="icon-btn" data-action="edit" title="Edit task" aria-label="Edit task">✎</button>
          <button class="icon-btn danger" data-action="delete" title="Delete task" aria-label="Delete task">✕</button>
        </div>
      </div>
      ${task.description ? `<p class="desc">${escapeHtml(task.description)}</p>` : ""}
      <div class="meta">
        <span class="tag priority-${task.priority}">${task.priority}</span>
        ${due}
      </div>
    </article>
  `;
}

function render() {
  for (const status of STATUSES) {
    const column = els.board.querySelector(`.column[data-status="${status}"]`);
    const zone = column.querySelector("[data-dropzone]");
    const items = tasks.filter((t) => t.status === status);

    column.querySelector("[data-count]").textContent = items.length;
    zone.innerHTML = items.length
      ? items.map(taskCard).join("")
      : `<div class="empty">No tasks here</div>`;
  }

  const done = tasks.filter((t) => t.status === "done").length;
  els.summary.textContent = tasks.length
    ? `${tasks.length} task${tasks.length === 1 ? "" : "s"} · ${done} completed`
    : "No tasks yet";
}

/* ---------------- dialog ---------------- */

function openDialog(task = null) {
  els.formError.textContent = "";
  els.form.reset();
  els.status.value = "todo";
  els.priority.value = "medium";

  if (task) {
    els.dialogTitle.textContent = "Edit task";
    els.id.value = task.id;
    els.title.value = task.title;
    els.description.value = task.description ?? "";
    els.status.value = task.status;
    els.priority.value = task.priority;
    els.dueDate.value = task.due_date ?? "";
  } else {
    els.dialogTitle.textContent = "New task";
    els.id.value = "";
  }

  els.dialog.showModal();
  els.title.focus();
}

function closeDialog() {
  els.dialog.close();
}

async function submitForm(event) {
  event.preventDefault();
  els.formError.textContent = "";

  const id = els.id.value;
  const payload = {
    title: els.title.value.trim(),
    description: els.description.value.trim() || null,
    status: els.status.value,
    priority: els.priority.value,
    due_date: els.dueDate.value || null,
  };

  if (!payload.title) {
    els.formError.textContent = "Title is required.";
    return;
  }

  try {
    if (id) {
      await api(`${API}/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
      showToast("Task updated");
    } else {
      await api(API, { method: "POST", body: JSON.stringify(payload) });
      showToast("Task created");
    }
    closeDialog();
    await loadTasks();
  } catch (err) {
    els.formError.textContent = err.message;
  }
}

/* ---------------- actions ---------------- */

async function deleteTask(id) {
  const task = tasks.find((t) => t.id === Number(id));
  if (!task) return;
  if (!confirm(`Delete "${task.title}"?`)) return;

  try {
    await api(`${API}/${id}`, { method: "DELETE" });
    showToast("Task deleted");
    await loadTasks();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function moveTask(id, status) {
  const task = tasks.find((t) => t.id === Number(id));
  if (!task || task.status === status) return;

  const previous = task.status;
  task.status = status; // optimistic update
  render();

  try {
    await api(`${API}/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
  } catch (err) {
    task.status = previous;
    render();
    showToast(err.message, true);
  }
}

/* ---------------- events ---------------- */

els.newBtn.addEventListener("click", () => openDialog());
els.cancelBtn.addEventListener("click", () => closeDialog());
els.form.addEventListener("submit", submitForm);

els.board.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const card = btn.closest(".card");
  const task = tasks.find((t) => t.id === Number(card.dataset.id));
  if (!task) return;

  if (btn.dataset.action === "edit") openDialog(task);
  if (btn.dataset.action === "delete") deleteTask(task.id);
});

/* drag and drop */
let draggedId = null;

els.board.addEventListener("dragstart", (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  draggedId = card.dataset.id;
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", draggedId);
});

els.board.addEventListener("dragend", (e) => {
  e.target.closest(".card")?.classList.remove("dragging");
  els.board.querySelectorAll(".column.drag-over").forEach((c) => c.classList.remove("drag-over"));
  draggedId = null;
});

for (const column of els.board.querySelectorAll(".column")) {
  column.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    column.classList.add("drag-over");
  });
  column.addEventListener("dragleave", (e) => {
    if (!column.contains(e.relatedTarget)) column.classList.remove("drag-over");
  });
  column.addEventListener("drop", (e) => {
    e.preventDefault();
    column.classList.remove("drag-over");
    const id = e.dataTransfer.getData("text/plain") || draggedId;
    if (id) moveTask(id, column.dataset.status);
  });
}

/* filters */
let searchTimer;
els.search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadTasks, 250);
});
els.priorityFilter.addEventListener("change", loadTasks);

/* boot */
loadTasks();
setInterval(loadTasks, 60000);
