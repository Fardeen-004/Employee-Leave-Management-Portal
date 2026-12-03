(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.LeavePortal = api;
    if (root.document) {
      root.document.addEventListener("DOMContentLoaded", function () {
        api.initializeApp(root.document);
      }, { once: true });
    }
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY = "ittechgenie.leaveRequests";
  const STATUSES = ["Pending", "Approved", "Rejected"];

  function validateLeaveRequest(data) {
    const requiredFields = [
      ["employeeName", "Employee name is required."],
      ["employeeId", "Employee ID is required."],
      ["department", "Department is required."],
      ["leaveType", "Leave type is required."],
      ["startDate", "Start date is required."],
      ["endDate", "End date is required."],
      ["reason", "Reason is required."]
    ];
    for (const [field, message] of requiredFields) {
      if (typeof data[field] !== "string" || !data[field].trim()) {
        return { valid: false, message };
      }
    }
    if (!isValidDate(data.startDate) || !isValidDate(data.endDate)) {
      return { valid: false, message: "Enter valid start and end dates." };
    }
    if (data.endDate < data.startDate) {
      return { valid: false, message: "End date cannot be earlier than start date." };
    }
    return { valid: true, message: "" };
  }

  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function generateRequestId(existingRequests, now, random) {
    const currentTime = typeof now === "number" ? now : Date.now();
    const randomValue = typeof random === "number" ? random : Math.random();
    const baseId = "ITG-LV-" + currentTime.toString(36).toUpperCase() + "-" + Math.floor(randomValue * 0xFFFFFF).toString(36).toUpperCase().padStart(5, "0");
    const existingIds = new Set((existingRequests || []).map(function (request) { return request.id; }));
    if (!existingIds.has(baseId)) return baseId;

    let suffix = 1;
    while (existingIds.has(baseId + "-" + suffix)) suffix += 1;
    return baseId + "-" + suffix;
  }

  function createLeaveRequest(data, existingRequests, now, random) {
    const validation = validateLeaveRequest(data);
    if (!validation.valid) {
      const error = new Error(validation.message);
      error.name = "ValidationError";
      throw error;
    }
    return {
      id: generateRequestId(existingRequests, now, random),
      employeeName: data.employeeName.trim(),
      employeeId: data.employeeId.trim(),
      department: data.department.trim(),
      leaveType: data.leaveType.trim(),
      startDate: data.startDate,
      endDate: data.endDate,
      reason: data.reason.trim(),
      status: "Pending",
      submittedAt: new Date(typeof now === "number" ? now : Date.now()).toISOString()
    };
  }

  function loadLeaveRequests(storage) {
    const target = storage || getDefaultStorage();
    const serialized = target.getItem(STORAGE_KEY);
    if (!serialized) return [];
    const requests = JSON.parse(serialized);
    if (!Array.isArray(requests)) {
      throw new Error("Saved leave requests are not in the expected format.");
    }
    return requests;
  }

  function saveLeaveRequests(requests, storage) {
    const target = storage || getDefaultStorage();
    target.setItem(STORAGE_KEY, JSON.stringify(requests));
  }

  function updateRequestStatus(requests, requestId, status) {
    if (!STATUSES.includes(status) || status === "Pending") {
      throw new Error("Manager actions must set a request to Approved or Rejected.");
    }
    let updated = false;
    const result = requests.map(function (request) {
      if (request.id !== requestId) return request;
      if (request.status !== "Pending") return request;
      updated = true;
      return Object.assign({}, request, { status: status });
    });
    if (!updated) {
      throw new Error("The pending leave request could not be found.");
    }
    return result;
  }

  function getDefaultStorage() {
    if (typeof globalThis === "undefined" || !globalThis.localStorage) {
      throw new Error("Browser storage is not available.");
    }
    return globalThis.localStorage;
  }

  function initializeApp(doc) {
    if (!doc || doc.__leavePortalInitialized) return;
    doc.__leavePortalInitialized = true;

    const form = doc.getElementById("leave-form");
    const requestPanel = doc.getElementById("request-panel");
    const list = doc.getElementById("leave-list");
    const filter = doc.getElementById("status-filter");
    const roleSelect = doc.getElementById("role-select");
    const feedback = doc.getElementById("feedback");
    const emptyState = doc.getElementById("empty-state");
    let requests;

    try {
      requests = loadLeaveRequests();
    } catch (error) {
      requests = [];
      showFeedback(feedback, "Could not load saved requests: " + error.message, false);
    }

    function render() {
      renderCounts(doc, requests);
      renderRequests(doc, list, emptyState, requests, filter.value, roleSelect.value === "manager");
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      clearFeedback(feedback);
      const data = Object.fromEntries(new FormData(form).entries());
      const validation = validateLeaveRequest(data);
      if (!validation.valid) {
        showFeedback(feedback, validation.message, false);
        const invalidField = form.querySelector("[name='" + getFieldForMessage(validation.message) + "']");
        if (invalidField) invalidField.focus();
        return;
      }

      const request = createLeaveRequest(data, requests);
      const nextRequests = [request].concat(requests);
      try {
        saveLeaveRequests(nextRequests);
      } catch (error) {
        showFeedback(feedback, "Could not save your request: " + error.message, false);
        return;
      }
      requests = nextRequests;
      form.reset();
      showFeedback(feedback, "Request " + request.id + " submitted and is Pending.", true);
      render();
    });

    list.addEventListener("click", function (event) {
      const button = event.target.closest("button[data-request-id][data-status]");
      if (!button) return;
      const requestId = button.getAttribute("data-request-id");
      const status = button.getAttribute("data-status");
      try {
        const nextRequests = updateRequestStatus(requests, requestId, status);
        saveLeaveRequests(nextRequests);
        requests = nextRequests;
        showFeedback(feedback, requestId + " marked " + status + ".", true);
        render();
      } catch (error) {
        showFeedback(feedback, error.message, false);
      }
    });

    filter.addEventListener("change", render);
    roleSelect.addEventListener("change", function () {
      const isManager = roleSelect.value === "manager";
      requestPanel.hidden = isManager;
      doc.getElementById("history-heading").textContent = isManager ? "All leave requests" : "Leave history";
      doc.getElementById("page-title").textContent = isManager ? "Manager dashboard" : "Leave management";
      doc.getElementById("page-intro").textContent = isManager
        ? "Review incoming requests and keep your team moving."
        : "Plan time away and keep track of your requests.";
      render();
    });

    render();
  }

  function renderCounts(doc, requests) {
    doc.getElementById("count-total").textContent = String(requests.length);
    for (const status of STATUSES) {
      const count = requests.filter(function (request) { return request.status === status; }).length;
      doc.getElementById("count-" + status.toLowerCase()).textContent = String(count);
    }
  }

  function renderRequests(doc, list, emptyState, requests, filterStatus, isManager) {
    list.replaceChildren();
    const visibleRequests = requests.filter(function (request) {
      return filterStatus === "All" || request.status === filterStatus;
    });
    for (const request of visibleRequests) {
      const row = doc.createElement("tr");
      const idCell = doc.createElement("td");
      const id = doc.createElement("span");
      id.className = "request-id";
      id.textContent = request.id;
      const employee = doc.createElement("span");
      employee.className = "employee-meta";
      employee.textContent = isManager ? request.employeeName + " · " + request.employeeId : request.department;
      idCell.append(id, employee);

      const leaveCell = doc.createElement("td");
      const leaveType = doc.createElement("span");
      leaveType.className = "leave-name";
      leaveType.textContent = request.leaveType;
      const department = doc.createElement("span");
      department.className = "employee-meta";
      department.textContent = isManager ? request.department : request.reason;
      leaveCell.append(leaveType, department);

      const dateCell = doc.createElement("td");
      const dates = doc.createElement("span");
      dates.textContent = request.startDate;
      const endDate = doc.createElement("span");
      endDate.className = "date-meta";
      endDate.textContent = "to " + request.endDate;
      dateCell.append(dates, endDate);

      const statusCell = doc.createElement("td");
      const status = doc.createElement("span");
      status.className = "status-pill status-" + request.status.toLowerCase();
      status.textContent = request.status;
      statusCell.append(status);

      const actionCell = doc.createElement("td");
      actionCell.className = "action-cell";
      if (isManager && request.status === "Pending") {
        actionCell.append(
          createActionButton(doc, request.id, "Approved", "Approve"),
          doc.createTextNode(" "),
          createActionButton(doc, request.id, "Rejected", "Reject", true)
        );
      }
      row.append(idCell, leaveCell, dateCell, statusCell, actionCell);
      list.append(row);
    }
    emptyState.hidden = visibleRequests.length > 0;
    emptyState.querySelector("strong").textContent = requests.length ? "No matching requests" : "No leave requests yet";
    emptyState.querySelector("p").textContent = requests.length
      ? "Try a different status filter."
      : "Your requests will appear here once submitted.";
  }

  function createActionButton(doc, requestId, status, label, reject) {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "action-button" + (reject ? " reject" : "");
    button.setAttribute("data-request-id", requestId);
    button.setAttribute("data-status", status);
    button.textContent = label;
    return button;
  }

  function getFieldForMessage(message) {
    if (message.includes("Employee name")) return "employeeName";
    if (message.includes("Employee ID")) return "employeeId";
    if (message.includes("Department")) return "department";
    if (message.includes("Leave type")) return "leaveType";
    if (message.includes("Start date")) return "startDate";
    if (message.includes("End date")) return "endDate";
    if (message.includes("Reason")) return "reason";
    return "startDate";
  }

  function showFeedback(element, message, success) {
    element.textContent = message;
    element.classList.toggle("success", success);
    element.hidden = false;
  }

  function clearFeedback(element) {
    element.textContent = "";
    element.classList.remove("success");
    element.hidden = true;
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    STATUSES: STATUSES.slice(),
    validateLeaveRequest: validateLeaveRequest,
    generateRequestId: generateRequestId,
    createLeaveRequest: createLeaveRequest,
    loadLeaveRequests: loadLeaveRequests,
    saveLeaveRequests: saveLeaveRequests,
    updateRequestStatus: updateRequestStatus,
    initializeApp: initializeApp
  };
}));