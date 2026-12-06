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
  const TOTAL_LEAVE_BALANCE = 24;
 
  const STATUSES = ["Pending", "Approved", "Rejected"];
 
  let leaveRequests = [];
  let isManagerView = false;
 
  // ----------------------------------------
  // 2. STORAGE FUNCTIONS
  // ----------------------------------------
 
  function loadLeaveRequests() {
    try {
      const savedRequests = localStorage.getItem(STORAGE_KEY);
 
      if (!savedRequests) {
        return [];
      }
 
      const parsedRequests = JSON.parse(savedRequests);
 
      return Array.isArray(parsedRequests) ? parsedRequests : [];
    } catch (error) {
      console.error("Unable to load leave requests:", error);
      return [];
    }
  }
 
  function saveLeaveRequests(requests) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(requests));
      return true;
    } catch (error) {
      console.error("Unable to save leave requests:", error);
      return false;
    }
  }
 
  // ----------------------------------------
  // 3. REQUEST ID GENERATION
  // ----------------------------------------
 
  function generateRequestId() {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return "LV-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    }
 
    return "LV-" + Date.now().toString(36).toUpperCase();
  }
 
  // ----------------------------------------
  // 4. VALIDATION FUNCTIONS
  // ----------------------------------------
 
  function validateLeaveRequest(request) {
    const errors = [];
 
    if (!request.employeeName || !request.employeeName.trim()) {
      errors.push("Employee name is required.");
    }
 
    if (!request.employeeId || !request.employeeId.trim()) {
      errors.push("Employee ID is required.");
    }
 
    if (!request.department || !request.department.trim()) {
      errors.push("Department is required.");
    }
 
    if (!request.leaveType) {
      errors.push("Please select a leave type.");
    }
 
    if (!request.startDate || !request.endDate) {
      errors.push("Please select both leave dates.");
    }
 
    if (
      request.startDate &&
      request.endDate &&
      request.endDate < request.startDate
    ) {
      errors.push("End date cannot be earlier than start date.");
    }
 
    if (!request.reason || !request.reason.trim()) {
      errors.push("Please provide a reason for your leave.");
    }
 
    return {
      valid: errors.length === 0,
      errors: errors
    };
  }
 
  // ----------------------------------------
  // 5. LEAVE DAY CALCULATION
  // ----------------------------------------
 
  function calculateLeaveDays(startDate, endDate) {
    if (!startDate || !endDate || endDate < startDate) {
      return 0;
    }
 
    const start = new Date(startDate + "T00:00:00");
    const end = new Date(endDate + "T00:00:00");
 
    const difference = end.getTime() - start.getTime();
 
    return Math.floor(difference / (1000 * 60 * 60 * 24)) + 1;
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
 
  function calculateAvailableLeaves(requests) {
    const usedLeaves = calculateUsedLeaves(requests);
 
    return Math.max(0, TOTAL_LEAVE_BALANCE - usedLeaves);
  }
 
  // ----------------------------------------
  // 6. CREATE LEAVE REQUEST
  // ----------------------------------------
 
  function createLeaveRequest(formData) {
    const request = {
      id: generateRequestId(),
      employeeName: formData.employeeName.trim(),
      employeeId: formData.employeeId.trim(),
      department: formData.department.trim(),
      leaveType: formData.leaveType,
      startDate: formData.startDate,
      endDate: formData.endDate,
      reason: formData.reason.trim(),
      status: "Pending",
      submittedAt: new Date().toISOString()
    };
 
    const validation = validateLeaveRequest(request);
 
    if (!validation.valid) {
      return {
        success: false,
        errors: validation.errors
      };
    }
 
    leaveRequests.push(request);
 
    const saved = saveLeaveRequests(leaveRequests);
 
    if (!saved) {
      leaveRequests.pop();
 
      return {
        success: false,
        errors: ["Unable to save the request. Please try again."]
      };
    }
 
    return {
      success: true,
      request: request
    };
  }
 
  // ----------------------------------------
  // 7. UPDATE REQUEST STATUS
  // ----------------------------------------
 
  function updateRequestStatus(requestId, newStatus) {
    if (!STATUSES.includes(newStatus)) {
      return false;
    }
 
    const request = leaveRequests.find(function (item) {
      return item.id === requestId;
    });
 
    if (!request || request.status !== "Pending") {
      return false;
    }
 
    request.status = newStatus;
    request.updatedAt = new Date().toISOString();
 
    const saved = saveLeaveRequests(leaveRequests);
 
    if (!saved) {
      request.status = "Pending";
      delete request.updatedAt;
      return false;
    }
 
    return true;
  }
 
  // ----------------------------------------
  // 8. CSV EXPORT FUNCTION
  // ----------------------------------------
 
  function exportVisibleLeaveRequests(requests, filterStatus) {
    const visible = requests.filter(function (request) {
      return filterStatus === "All" || request.status === filterStatus;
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
  // 9. DOM HELPER FUNCTIONS
  // ----------------------------------------
 
  function getElement(document, id) {
    return document.getElementById(id);
  }
 
  function showFeedback(document, message, type) {
    const feedback = getElement(document, "feedback");
 
    if (!feedback) {
      return;
    }
 
    feedback.textContent = message;
    feedback.className = "feedback " + (type || "success");
    feedback.hidden = false;
  }
 
  function clearFeedback(document) {
    const feedback = getElement(document, "feedback");
 
    if (feedback) {
      feedback.textContent = "";
      feedback.hidden = true;
    }
  }
 
  function formatDate(dateValue) {
    if (!dateValue) {
      return "N/A";
    }
 
    const date = new Date(dateValue + "T00:00:00");
 
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }
 
  // ----------------------------------------
  // 10. SUMMARY COUNTS
  // ----------------------------------------
 
  function updateSummary(document) {
    const total = leaveRequests.length;
 
    const pending = leaveRequests.filter(function (request) {
      return request.status === "Pending";
    }).length;
 
    const approved = leaveRequests.filter(function (request) {
      return request.status === "Approved";
    }).length;
 
    const rejected = leaveRequests.filter(function (request) {
      return request.status === "Rejected";
    }).length;
 
    const totalElement = getElement(document, "count-total");
    const pendingElement = getElement(document, "count-pending");
    const approvedElement = getElement(document, "count-approved");
    const rejectedElement = getElement(document, "count-rejected");
 
    if (totalElement) totalElement.textContent = total;
    if (pendingElement) pendingElement.textContent = pending;
    if (approvedElement) approvedElement.textContent = approved;
    if (rejectedElement) rejectedElement.textContent = rejected;
  }
 
  // ----------------------------------------
  // 11. LEAVE BALANCE
  // ----------------------------------------
 
  function updateLeaveBalance(document) {
    const used = calculateUsedLeaves(leaveRequests);
    const available = calculateAvailableLeaves(leaveRequests);
 
    const availableElement = getElement(document, "available-leaves");
    const usedElement = getElement(document, "used-leaves");
 
    if (availableElement) {
      availableElement.textContent = available;
    }
 
    if (usedElement) {
      usedElement.textContent = used;
    }
  }
 
  // ----------------------------------------
  // 12. CREATE REQUEST CARD
  // ----------------------------------------
 
  function createRequestCard(document, request) {
    const card = document.createElement("article");
    card.className = "leave-card";
 
    const header = document.createElement("div");
    header.className = "leave-card-header";
 
    const employeeDetails = document.createElement("div");
 
    const employeeName = document.createElement("h3");
    employeeName.textContent = request.employeeName;
 
    const employeeInfo = document.createElement("p");
    employeeInfo.textContent =
      request.employeeId + " � " + request.department;
 
    employeeDetails.appendChild(employeeName);
    employeeDetails.appendChild(employeeInfo);
 
    const status = document.createElement("span");
    status.className =
      "status-badge status-" + request.status.toLowerCase();
 
    status.textContent = request.status;
 
    header.appendChild(employeeDetails);
    header.appendChild(status);
 
    const details = document.createElement("div");
    details.className = "leave-card-details";
 
    const leaveType = document.createElement("p");
    leaveType.textContent = "Leave Type: " + request.leaveType;
 
    const dateRange = document.createElement("p");
    dateRange.textContent =
      "Dates: " +
      formatDate(request.startDate) +
      " - " +
      formatDate(request.endDate);
 
    const days = document.createElement("p");
    days.textContent =
      "Duration: " +
      calculateLeaveDays(request.startDate, request.endDate) +
      " day(s)";
 
    const reason = document.createElement("p");
    reason.textContent = "Reason: " + request.reason;
 
    details.appendChild(leaveType);
    details.appendChild(dateRange);
    details.appendChild(days);
    details.appendChild(reason);
 
    card.appendChild(header);
    card.appendChild(details);
 
    if (isManagerView && request.status === "Pending") {
      const actions = document.createElement("div");
      actions.className = "request-actions";
 
      const approveButton = document.createElement("button");
      approveButton.type = "button";
      approveButton.className = "approve-button";
      approveButton.textContent = "Approve";
      approveButton.dataset.action = "approve";
      approveButton.dataset.id = request.id;
 
      const rejectButton = document.createElement("button");
      rejectButton.type = "button";
      rejectButton.className = "reject-button";
      rejectButton.textContent = "Reject";
      rejectButton.dataset.action = "reject";
      rejectButton.dataset.id = request.id;
 
      actions.appendChild(approveButton);
      actions.appendChild(rejectButton);
 
      card.appendChild(actions);
    }
 
    return card;
  }
 
  // ----------------------------------------
  // 13. RENDER LEAVE REQUESTS
  // ----------------------------------------
 
  function renderLeaveRequests(document) {
    const leaveList = getElement(document, "leave-list");
    const emptyState = getElement(document, "empty-state");
    const statusFilter = getElement(document, "status-filter");
 
    if (!leaveList) {
      return;
    }
 
    const filterStatus = statusFilter
      ? statusFilter.value
      : "All";
 
    const visibleRequests = leaveRequests.filter(function (request) {
      return filterStatus === "All" ||
        request.status === filterStatus;
    });
 
    leaveList.replaceChildren();
 
    if (visibleRequests.length === 0) {
      if (emptyState) {
        emptyState.hidden = false;
      }
 
      return;
    }
 
    if (emptyState) {
      emptyState.hidden = true;
    }
 
    visibleRequests.forEach(function (request) {
      const card = createRequestCard(document, request);
      leaveList.appendChild(card);
    });
  }
 
  // ----------------------------------------
  // 14. REFRESH APPLICATION
  // ----------------------------------------
 
  function refreshApplication(document) {
    updateSummary(document);
    updateLeaveBalance(document);
    renderLeaveRequests(document);
  }
 
  // ----------------------------------------
  // 15. EMPLOYEE / MANAGER VIEW
  // ----------------------------------------
 
  function updateView(document) {
    const managerToggle = getElement(document, "manager-toggle");
    const modeIndicator = getElement(document, "mode-indicator");
    const pageTitle = getElement(document, "page-title");
    const pageIntro = getElement(document, "page-intro");
    const requestPanel = getElement(document, "request-panel");
    const historyHeading = getElement(document, "history-heading");
 
    if (managerToggle) {
      managerToggle.textContent = isManagerView
        ? "Switch to Employee View"
        : "Switch to Manager View";
    }
 
    if (modeIndicator) {
      modeIndicator.textContent = isManagerView
        ? "Manager View"
        : "Employee View";
    }
 
    if (pageTitle) {
      pageTitle.textContent = isManagerView
        ? "Leave Management"
        : "Employee Leave Portal";
    }
 
    if (pageIntro) {
      pageIntro.textContent = isManagerView
        ? "Review employee leave requests and update their status."
        : "Submit and track your leave requests.";
    }
 
    if (requestPanel) {
      requestPanel.hidden = isManagerView;
    }
 
    if (historyHeading) {
      historyHeading.textContent = isManagerView
        ? "Employee Leave Requests"
        : "My Leave History";
    }
 
    refreshApplication(document);
  }
 
  // ----------------------------------------
  // 16. HANDLE FORM SUBMISSION
  // ----------------------------------------
 
  function handleFormSubmit(event, document) {
    event.preventDefault();
    clearFeedback(document);
 
    const form = event.currentTarget;
    const formData = new FormData(form);
 
    const requestData = {
      employeeName: formData.get("employeeName") || "",
      employeeId: formData.get("employeeId") || "",
      department: formData.get("department") || "",
      leaveType: formData.get("leaveType") || "",
      startDate: formData.get("startDate") || "",
      endDate: formData.get("endDate") || "",
      reason: formData.get("reason") || ""
    };
 
    const result = createLeaveRequest(requestData);
 
    if (!result.success) {
      showFeedback(
        document,
        result.errors.join(" "),
        "error"
      );
 
      return;
    }
 
    form.reset();
 
    const statusFilter = getElement(document, "status-filter");
 
    if (statusFilter) {
      statusFilter.value = "All";
    }
 
    refreshApplication(document);
 
    showFeedback(
      document,
      "Leave request submitted successfully. Request ID: " +
        result.request.id,
      "success"
    );
  }
 
  // ----------------------------------------
  // 17. HANDLE APPROVE / REJECT ACTIONS
  // ----------------------------------------
 
  function handleRequestAction(event, document) {
    const button = event.target.closest("button[data-action]");
 
    if (!button) {
      return;
    }
 
    const requestId = button.dataset.id;
    const action = button.dataset.action;
 
    if (!requestId || !isManagerView) {
      return;
    }
 
    let newStatus;
 
    if (action === "approve") {
      newStatus = "Approved";
    } else if (action === "reject") {
      newStatus = "Rejected";
    } else {
      return;
    }
 
    const updated = updateRequestStatus(requestId, newStatus);
 
    if (!updated) {
      showFeedback(
        document,
        "Unable to update this request. Please try again.",
        "error"
      );
 
      return;
    }
 
    refreshApplication(document);
 
    showFeedback(
      document,
      "Leave request " + newStatus.toLowerCase() + " successfully.",
      "success"
    );
  }
 
  // ----------------------------------------
  // 18. HANDLE CSV EXPORT
  // ----------------------------------------
 
  function handleExport(document) {
    const statusFilter = getElement(document, "status-filter");
 
    const filterStatus = statusFilter
      ? statusFilter.value
      : "All";
 
    const csvContent = exportVisibleLeaveRequests(
      leaveRequests,
      filterStatus
    );
 
    if (!csvContent) {
      showFeedback(
        document,
        "No leave requests available to export.",
        "error"
      );
 
      return;
    }
 
    const blob = new Blob(
      [csvContent],
      { type: "text/csv;charset=utf-8;" }
    );
 
    const url = URL.createObjectURL(blob);
 
    const downloadLink = document.createElement("a");
 
    downloadLink.href = url;
    downloadLink.download = "leave-history.csv";
 
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
 
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
 
    showFeedback(
      document,
      "Leave history exported successfully.",
      "success"
    );
  }
 
  // ----------------------------------------
  // 19. INITIALIZE APPLICATION
  // ----------------------------------------
 
  function initializeApp(document) {
    leaveRequests = loadLeaveRequests();
 
    const leaveForm = getElement(document, "leave-form");
    const managerToggle = getElement(document, "manager-toggle");
    const statusFilter = getElement(document, "status-filter");
    const leaveList = getElement(document, "leave-list");
    const exportButton = getElement(document, "export-leaves");
 
    // Make the manager toggle visible.
    if (managerToggle) {
      managerToggle.hidden = false;
 
      managerToggle.addEventListener("click", function () {
        isManagerView = !isManagerView;
        clearFeedback(document);
        updateView(document);
      });
    }
 
    // Handle leave form submission.
    if (leaveForm) {
      leaveForm.addEventListener("submit", function (event) {
        handleFormSubmit(event, document);
      });
    }
 
    // Handle status filtering.
    if (statusFilter) {
      statusFilter.addEventListener("change", function () {
        renderLeaveRequests(document);
      });
    }
 
    // Handle manager approve/reject actions.
    if (leaveList) {
      leaveList.addEventListener("click", function (event) {
        handleRequestAction(event, document);
      });
    }
 
    // Handle CSV export.
    if (exportButton) {
      exportButton.addEventListener("click", function () {
        handleExport(document);
      });
    }
 
    updateView(document);
  }
 
  // ----------------------------------------
  // 20. PUBLIC API
  // ----------------------------------------
 
  return {
    initializeApp: initializeApp,
    validateLeaveRequest: validateLeaveRequest,
    generateRequestId: generateRequestId,
    createLeaveRequest: createLeaveRequest,
    updateRequestStatus: updateRequestStatus,
    calculateLeaveDays: calculateLeaveDays,
    calculateUsedLeaves: calculateUsedLeaves,
    calculateAvailableLeaves: calculateAvailableLeaves,
    exportVisibleLeaveRequests: exportVisibleLeaveRequests,
    loadLeaveRequests: loadLeaveRequests,
    saveLeaveRequests: saveLeaveRequests
  };
}));