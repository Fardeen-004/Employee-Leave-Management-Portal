(function (root, factory) {
  const api = factory();
 
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
 
  if (root) {
    root.LeavePortal = api;
 
    if (root.document) {
      root.document.addEventListener(
        "DOMContentLoaded",
        function () {
          api.initializeApp(root.document);
        },
        { once: true }
      );
    }
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
 
  // ----------------------------------------
  // 1. CONFIGURATION
  // ----------------------------------------
 
  const STORAGE_KEY = "ittechgenie.leaveRequests";
 
  const STATUSES = ["Pending", "Approved", "Rejected"];
 
  // ----------------------------------------
  // 2. VALIDATION
  // ----------------------------------------
 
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
      if (
        typeof data[field] !== "string" ||
        !data[field].trim()
      ) {
        return {
          valid: false,
          message: message
        };
      }
    }
 
    if (
      !isValidDate(data.startDate) ||
      !isValidDate(data.endDate)
    ) {
      return {
        valid: false,
        message: "Enter valid start and end dates."
      };
    }
 
    if (data.endDate < data.startDate) {
      return {
        valid: false,
        message: "End date cannot be earlier than start date."
      };
    }
 
    return {
      valid: true,
      message: ""
    };
  }
 
  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
 
    const date = new Date(value + "T00:00:00Z");
 
    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }
 
  // ----------------------------------------
  // 3. REQUEST ID GENERATION
  // ----------------------------------------
 
  function generateRequestId(existingRequests, now, random) {
    const currentTime =
      typeof now === "number" ? now : Date.now();
 
    const randomValue =
      typeof random === "number" ? random : Math.random();
 
    const baseId =
      "ITG-LV-" +
      currentTime.toString(36).toUpperCase() +
      "-" +
      Math.floor(randomValue * 0xFFFFFF)
        .toString(36)
        .toUpperCase()
        .padStart(5, "0");
 
    const existingIds = new Set(
      (existingRequests || []).map(function (request) {
        return request.id;
      })
    );
 
    if (!existingIds.has(baseId)) {
      return baseId;
    }
 
    let suffix = 1;
 
    while (existingIds.has(baseId + "-" + suffix)) {
      suffix += 1;
    }
 
    return baseId + "-" + suffix;
  }
 
  // ----------------------------------------
  // 4. CREATE LEAVE REQUEST
  // ----------------------------------------
 
  function createLeaveRequest(data, existingRequests, now, random) {
    const validation = validateLeaveRequest(data);
 
    if (!validation.valid) {
      const error = new Error(validation.message);
      error.name = "ValidationError";
      throw error;
    }
 
    const request = {
      id: generateRequestId(existingRequests, now, random),
      employeeName: data.employeeName.trim(),
      employeeId: data.employeeId.trim(),
      department: data.department.trim(),
      leaveType: data.leaveType.trim(),
      startDate: data.startDate,
      endDate: data.endDate,
      reason: data.reason.trim(),
      status: "Pending",
      submittedAt: new Date(
        typeof now === "number" ? now : Date.now()
      ).toISOString()
    };
 
    return request;
  }
 
  // ----------------------------------------
  // 5. LOCAL STORAGE
  // ----------------------------------------
 
  function getDefaultStorage() {
    if (
      typeof globalThis === "undefined" ||
      !globalThis.localStorage
    ) {
      throw new Error("Browser storage is not available.");
    }
 
    return globalThis.localStorage;
  }
 
  function loadLeaveRequests(storage) {
    const target = storage || getDefaultStorage();
 
    const serialized = target.getItem(STORAGE_KEY);
 
    if (!serialized) {
      return [];
    }
 
    const requests = JSON.parse(serialized);
 
    if (!Array.isArray(requests)) {
      throw new Error(
        "Saved leave requests are not in the expected format."
      );
    }
 
    return requests;
  }
 
  function saveLeaveRequests(requests, storage) {
    const target = storage || getDefaultStorage();
 
    target.setItem(
      STORAGE_KEY,
      JSON.stringify(requests)
    );
  }
 
  // ----------------------------------------
  // 6. APPROVE / REJECT REQUEST
  // ----------------------------------------
 
  function updateRequestStatus(requests, requestId, status) {
    if (
      !STATUSES.includes(status) ||
      status === "Pending"
    ) {
      throw new Error(
        "Manager actions must set a request to Approved or Rejected."
      );
    }
 
    let updated = false;
 
    const result = requests.map(function (request) {
      if (request.id !== requestId) {
        return request;
      }
 
      if (request.status !== "Pending") {
        return request;
      }
 
      updated = true;
 
      return Object.assign({}, request, {
        status: status
      });
    });
 
    if (!updated) {
      throw new Error(
        "The pending leave request could not be found."
      );
    }
 
    return result;
  }
 
  // ----------------------------------------
  // 7. LEAVE DAY CALCULATION
  // ----------------------------------------
 
  function calculateLeaveDays(startDate, endDate) {
    if (
      !isValidDate(startDate) ||
      !isValidDate(endDate) ||
      endDate < startDate
    ) {
      return 0;
    }
 
    const start = new Date(startDate + "T00:00:00Z");
    const end = new Date(endDate + "T00:00:00Z");
 
    const difference = end.getTime() - start.getTime();
 
    return Math.floor(
      difference / (1000 * 60 * 60 * 24)
    ) + 1;
  }
 
  function calculateUsedLeaves(requests) {
    return requests.reduce(function (total, request) {
      if (request.status === "Approved") {
        return total + calculateLeaveDays(
          request.startDate,
          request.endDate
        );
      }
 
      return total;
    }, 0);
  }
 
  // ----------------------------------------
  // 8. CSV EXPORT
  // ----------------------------------------
 
  function exportVisibleLeaveRequests(requests, filterStatus) {
    const visible = requests.filter(function (request) {
      return (
        filterStatus === "All" ||
        request.status === filterStatus
      );
    });
 
    return visible.map(function (request) {
      return [
        request.id,
        request.employeeName,
        request.employeeId,
        request.leaveType,
        request.startDate,
        request.endDate,
        request.status
      ].join(",");
    }).join("\n");
  }
 
  // ----------------------------------------
  // 9. FEEDBACK
  // ----------------------------------------
 
  function showFeedback(element, message, success) {
    if (!element) return;
 
    element.textContent = message;
    element.classList.toggle("success", Boolean(success));
    element.hidden = false;
  }
 
  function clearFeedback(element) {
    if (!element) return;
 
    element.textContent = "";
    element.classList.remove("success");
    element.hidden = true;
  }
 
  // ----------------------------------------
  // 10. SUMMARY COUNTS
  // ----------------------------------------
 
  function renderCounts(doc, requests) {
    const totalElement = doc.getElementById("count-total");
 
    if (totalElement) {
      totalElement.textContent = String(requests.length);
    }
 
    STATUSES.forEach(function (status) {
      const count = requests.filter(function (request) {
        return request.status === status;
      }).length;
 
      const element = doc.getElementById(
        "count-" + status.toLowerCase()
      );
 
      if (element) {
        element.textContent = String(count);
      }
    });
  }
 
  // ----------------------------------------
  // 11. RENDER REQUESTS
  // ----------------------------------------
 
  function renderRequests(
    doc,
    list,
    emptyState,
    requests,
    filterStatus,
    isManager
  ) {
    if (!list) return;
 
    list.replaceChildren();
 
    const visibleRequests = requests.filter(function (request) {
      return (
        filterStatus === "All" ||
        request.status === filterStatus
      );
    });
 
    visibleRequests.forEach(function (request) {
      const row = doc.createElement("tr");
 
      // Request ID and employee details
      const idCell = doc.createElement("td");
 
      const id = doc.createElement("span");
      id.className = "request-id";
      id.textContent = request.id;
 
      const employee = doc.createElement("span");
      employee.className = "employee-meta";
      employee.textContent = isManager
        ? request.employeeName + " � " + request.employeeId
        : request.department;
 
      idCell.append(id, employee);
 
      // Leave details
      const leaveCell = doc.createElement("td");
 
      const leaveType = doc.createElement("span");
      leaveType.className = "leave-name";
      leaveType.textContent = request.leaveType;
 
      const details = doc.createElement("span");
      details.className = "employee-meta";
      details.textContent = isManager
        ? request.department
        : request.reason;
 
      leaveCell.append(leaveType, details);
 
      // Dates
      const dateCell = doc.createElement("td");
 
      const startDate = doc.createElement("span");
      startDate.textContent = request.startDate;
 
      const endDate = doc.createElement("span");
      endDate.className = "date-meta";
      endDate.textContent = "to " + request.endDate;
 
      dateCell.append(startDate, endDate);
 
      // Status
      const statusCell = doc.createElement("td");
 
      const status = doc.createElement("span");
      status.className =
        "status-pill status-" + request.status.toLowerCase();
 
      status.textContent = request.status;
 
      statusCell.append(status);
 
      // Manager actions
      const actionCell = doc.createElement("td");
      actionCell.className = "action-cell";
 
      if (isManager && request.status === "Pending") {
        actionCell.append(
          createActionButton(
            doc,
            request.id,
            "Approved",
            "Approve"
          ),
          doc.createTextNode(" "),
          createActionButton(
            doc,
            request.id,
            "Rejected",
            "Reject",
            true
          )
        );
      }
 
      row.append(
        idCell,
        leaveCell,
        dateCell,
        statusCell,
        actionCell
      );
 
      list.appendChild(row);
    });
 
    if (emptyState) {
      emptyState.hidden = visibleRequests.length > 0;
 
      const heading = emptyState.querySelector("strong");
      const description = emptyState.querySelector("p");
 
      if (heading) {
        heading.textContent = requests.length
          ? "No matching requests"
          : "No leave requests yet";
      }
 
      if (description) {
        description.textContent = requests.length
          ? "Try a different status filter."
          : "Your requests will appear here once submitted.";
      }
    }
  }
 
  // ----------------------------------------
  // 12. ACTION BUTTON
  // ----------------------------------------
 
  function createActionButton(
    doc,
    requestId,
    status,
    label,
    reject
  ) {
    const button = doc.createElement("button");
 
    button.type = "button";
    button.className =
      "action-button" + (reject ? " reject" : "");
 
    button.setAttribute("data-request-id", requestId);
    button.setAttribute("data-status", status);
 
    button.textContent = label;
 
    return button;
  }
 
  // ----------------------------------------
  // 13. FORM FIELD HELPER
  // ----------------------------------------
 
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
 
  // ----------------------------------------
  // 14. INITIALIZE APPLICATION
  // ----------------------------------------
 
  function initializeApp(doc) {
    if (!doc || doc.__leavePortalInitialized) {
      return;
    }
 
    doc.__leavePortalInitialized = true;
 
    const form = doc.getElementById("leave-form");
    const requestPanel = doc.getElementById("request-panel");
    const list = doc.getElementById("leave-list");
    const filter = doc.getElementById("status-filter");
    const roleSelect = doc.getElementById("role-select");
    const feedback = doc.getElementById("feedback");
    const emptyState = doc.getElementById("empty-state");
 
    let requests = [];
 
    // Load saved requests safely.
    try {
      requests = loadLeaveRequests();
    } catch (error) {
      showFeedback(
        feedback,
        "Could not load saved requests: " + error.message,
        false
      );
    }
 
    // Render all portal information.
    function render() {
      renderCounts(doc, requests);
 
      renderRequests(
        doc,
        list,
        emptyState,
        requests,
        filter ? filter.value : "All",
        roleSelect && roleSelect.value === "manager"
      );
    }
 
    // --------------------------------------
    // Submit leave request
    // --------------------------------------
 
    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
 
        clearFeedback(feedback);
 
        const FormDataConstructor =
          doc.defaultView && doc.defaultView.FormData
            ? doc.defaultView.FormData
            : FormData;
 
        const formData = new FormDataConstructor(form);
 
        const data = Object.fromEntries(
          formData.entries()
        );
 
        const validation = validateLeaveRequest(data);
 
        if (!validation.valid) {
          showFeedback(
            feedback,
            validation.message,
            false
          );
 
          const fieldName = getFieldForMessage(
            validation.message
          );
 
          const invalidField = form.querySelector(
            "[name='" + fieldName + "']"
          );
 
          if (invalidField && typeof invalidField.focus === "function") {
            invalidField.focus();
          }
 
          return;
        }
 
        let request;
 
        try {
          request = createLeaveRequest(data, requests);
        } catch (error) {
          showFeedback(feedback, error.message, false);
          return;
        }
 
        const nextRequests = [request].concat(requests);
 
        try {
          saveLeaveRequests(nextRequests);
        } catch (error) {
          showFeedback(
            feedback,
            "Could not save your request: " + error.message,
            false
          );
 
          return;
        }
 
        requests = nextRequests;
 
        form.reset();
 
        if (filter) {
          filter.value = "All";
        }
 
        showFeedback(
          feedback,
          "Request " + request.id + " submitted and is Pending.",
          true
        );
 
        render();
      });
    }
 
    // --------------------------------------
    // Manager approve / reject actions
    // --------------------------------------
 
    if (list) {
      list.addEventListener("click", function (event) {
        const target = event.target;
 
        if (!target || typeof target.closest !== "function") {
          return;
        }
 
        const button = target.closest(
          "button[data-request-id][data-status]"
        );
 
        if (!button) return;
 
        if (!roleSelect || roleSelect.value !== "manager") {
          return;
        }
 
        const requestId = button.getAttribute("data-request-id");
        const status = button.getAttribute("data-status");
 
        try {
          const nextRequests = updateRequestStatus(
            requests,
            requestId,
            status
          );
 
          saveLeaveRequests(nextRequests);
 
          requests = nextRequests;
 
          showFeedback(
            feedback,
            requestId + " marked " + status + ".",
            true
          );
 
          render();
        } catch (error) {
          showFeedback(feedback, error.message, false);
        }
      });
    }
 
    // --------------------------------------
    // Filter requests
    // --------------------------------------
 
    if (filter) {
      filter.addEventListener("change", render);
    }
 
    // --------------------------------------
    // Switch employee / manager view
    // --------------------------------------
 
    if (roleSelect) {
      roleSelect.addEventListener("change", function () {
        const isManager = roleSelect.value === "manager";
 
        if (requestPanel) {
          requestPanel.hidden = isManager;
        }
 
        const historyHeading =
          doc.getElementById("history-heading");
 
        const pageTitle =
          doc.getElementById("page-title");
 
        const pageIntro =
          doc.getElementById("page-intro");
 
        if (historyHeading) {
          historyHeading.textContent = isManager
            ? "All leave requests"
            : "Leave history";
        }
 
        if (pageTitle) {
          pageTitle.textContent = isManager
            ? "Manager dashboard"
            : "Leave management";
        }
 
        if (pageIntro) {
          pageIntro.textContent = isManager
            ? "Review incoming requests and keep your team moving."
            : "Plan time away and keep track of your requests.";
        }
 
        clearFeedback(feedback);
        render();
      });
    }
 
    // --------------------------------------
    // Optional CSV export
    // --------------------------------------
 
    const exportButton = doc.getElementById("export-leaves");
 
    if (exportButton) {
      exportButton.addEventListener("click", function () {
        const csvContent = exportVisibleLeaveRequests(
          requests,
          filter ? filter.value : "All"
        );
 
        if (!csvContent) {
          showFeedback(
            feedback,
            "No leave requests available to export.",
            false
          );
          return;
        }
 
        const BlobConstructor =
          doc.defaultView && doc.defaultView.Blob
            ? doc.defaultView.Blob
            : Blob;
 
        const URLObject =
          doc.defaultView && doc.defaultView.URL
            ? doc.defaultView.URL
            : URL;
 
        const blob = new BlobConstructor(
          [csvContent],
          { type: "text/csv;charset=utf-8;" }
        );
 
        const url = URLObject.createObjectURL(blob);
        const link = doc.createElement("a");
 
        link.href = url;
        link.download = "leave-history.csv";
 
        doc.body.appendChild(link);
        link.click();
        link.remove();
 
        URLObject.revokeObjectURL(url);
 
        showFeedback(
          feedback,
          "Leave history exported successfully.",
          true
        );
      });
    }
 
    // Initial render.
    render();
  }
 
  // ----------------------------------------
  // 15. PUBLIC API
  // ----------------------------------------
 
  return {
    STORAGE_KEY: STORAGE_KEY,
    STATUSES: STATUSES.slice(),
 
    validateLeaveRequest: validateLeaveRequest,
    generateRequestId: generateRequestId,
    createLeaveRequest: createLeaveRequest,
 
    loadLeaveRequests: loadLeaveRequests,
    saveLeaveRequests: saveLeaveRequests,
 
    updateRequestStatus: updateRequestStatus,
 
    calculateLeaveDays: calculateLeaveDays,
    calculateUsedLeaves: calculateUsedLeaves,
 
    exportVisibleLeaveRequests: exportVisibleLeaveRequests,
 
    initializeApp: initializeApp
  };
}))