(function (root, factory) {
  const api = factory(root.LeavePortalStorage, root.LeavePortalManager, root.LeavePortalHolidays, root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (!(typeof module === "object" && module.exports) && root && root.document && root.LeavePortalStorage) {
    const start = () => api.start(root.document);
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function (Store, Manager, Holidays, root) {
  "use strict";

  if (!Store || !Manager || !Holidays) throw new Error("Load storage, manager, and holidays modules before leave-management.js.");

  const TYPES = {
    annual: "Annual Leave",
    casual: "Casual Leave",
    sick: "Sick Leave",
    restrictedHoliday: "Restricted Holiday"
  };
  const locations = Store.LOCATIONS;
  const $ = (id, doc) => doc.getElementById(id);

  function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function daysByYear(start, end) {
    if (!isValidDate(start) || !isValidDate(end) || end < start) return {};
    const counts = {};
    const cursor = new Date(`${start}T00:00:00Z`);
    const last = new Date(`${end}T00:00:00Z`);
    while (cursor <= last) {
      if (cursor.getUTCDay() !== 0 && cursor.getUTCDay() !== 6) {
        const year = String(cursor.getUTCFullYear());
        counts[year] = (counts[year] || 0) + 1;
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return counts;
  }

  function daysBetween(start, end) {
    return Object.values(daysByYear(start, end)).reduce((sum, days) => sum + days, 0);
  }

  function requestId(existing, now, random) {
    const timestamp = (typeof now === "number" ? now : Date.now()).toString(36).toUpperCase();
    const entropy = Math.floor((typeof random === "number" ? random : Math.random()) * 0xFFFFFF)
      .toString(36).toUpperCase().padStart(5, "0");
    const base = `ITG-LV-${timestamp}-${entropy}`;
    const ids = new Set(existing.map(request => request.requestId));
    if (!ids.has(base)) return base;
    let suffix = 1;
    while (ids.has(`${base}-${suffix}`)) suffix++;
    return `${base}-${suffix}`;
  }

  function message(element, text, isError) {
    element.textContent = text;
    element.classList.toggle("error", Boolean(isError));
    element.classList.toggle("success", Boolean(text) && !isError);
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
  }

  function formatDate(value) {
    if (!isValidDate(value)) return "Invalid date";
    return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", {
      day: "2-digit", month: "short", year: "numeric", timeZone: "UTC"
    });
  }

  function initializeApp(doc, options) {
    const settings = options || {};
    const storage = Store.create(settings.storage);
    const holidays = settings.holidays || [];
    storage.initialize(holidays);
    if (holidays.length) {
      const current = storage.read("holidays");
      const merged = current.slice();
      const identities = new Set(current.map(item => `${item.location}:${item.holidayDate}:${item.holidayName.toLowerCase()}`));
      holidays.forEach(item => {
        const identity = `${item.location}:${item.holidayDate}:${item.holidayName.toLowerCase()}`;
        if (!identities.has(identity)) {
          merged.push(item);
          identities.add(identity);
        }
      });
      if (merged.length !== current.length) storage.write("holidays", merged);
    }

    let editingEmployeeId = null;
    let decisionRequest = null;

    function currentData() {
      return storage.getAll();
    }

    function activeEmployee() {
      const employeeId = $("employeeSelect", doc).value || storage.read("settings").currentEmployeeId;
      return storage.read("employees").find(employee => employee.employeeId === employeeId) || storage.read("employees")[0] || null;
    }

    function getBalance(employeeId, type, year) {
      const record = storage.read("balances").find(item =>
        item.employeeId === employeeId && Number(item.leaveYear) === Number(year));
      const balance = record && record.leaveTypes[type];
      if (!balance) return { entitlement: 0, used: 0, available: 0 };
      return { ...balance, available: Math.max(0, Number(balance.entitlement) - Number(balance.used)) };
    }

    function renderEmployees() {
      const employees = storage.read("employees");
      const selector = $("employeeSelect", doc);
      selector.innerHTML = employees.map(employee =>
        `<option value="${escapeHtml(employee.employeeId)}">${escapeHtml(employee.employeeName)} (${escapeHtml(employee.employeeId)})</option>`
      ).join("");
      const savedId = storage.read("settings").currentEmployeeId;
      if (employees.some(employee => employee.employeeId === savedId)) selector.value = savedId;
      $("holidayLocation", doc).innerHTML = locations.map(location =>
        `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`
      ).join("");
      $("employeeLocation", doc).innerHTML = locations.map(location =>
        `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`
      ).join("");
      const selectedEmployee = activeEmployee();
      $("holidayLocation", doc).value = selectedEmployee ? selectedEmployee.location : locations[0];
      renderProfile();
      renderEmployeeTable();
    }

    function renderProfile() {
      const employee = activeEmployee();
      if (!employee) return;
      $("profileName", doc).textContent = employee.employeeName;
      $("profileMeta", doc).textContent = `${employee.employeeId} · ${employee.designation} · ${employee.department} · ${employee.location} · ${employee.email}`;
      $("profileName", doc).title = employee.role;
      $("profileMeta", doc).setAttribute("aria-label", `${employee.role} profile: ${$("profileMeta", doc).textContent}`);
      $("profileName", doc).parentElement.previousElementSibling.textContent = employee.employeeName
        .split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
    }

    function renderStats() {
      const employee = activeEmployee();
      if (!employee) return;
      const year = new Date().getFullYear();
      Object.keys(TYPES).forEach(type => {
        const balance = getBalance(employee.employeeId, type, year);
        $(`${type}Available`, doc).textContent = balance.available;
        $(`${type}Meta`, doc).textContent = `${balance.used} used · ${balance.entitlement} demo entitlement`;
      });
      $("pendingCount", doc).textContent = storage.read("requests").filter(request => request.status === "Pending").length;
    }

    function renderBalances() {
      const year = new Date().getFullYear();
      const rows = [];
      storage.read("employees").forEach(employee => {
        Object.entries(TYPES).forEach(([type, label]) => {
          const balance = getBalance(employee.employeeId, type, year);
          rows.push(`<tr><td>${escapeHtml(employee.employeeName)}<small class="table-subtitle">${escapeHtml(employee.employeeId)}</small></td><td>${escapeHtml(employee.location)}</td><td>${label}</td><td>${balance.entitlement}</td><td>${balance.used}</td><td><strong>${balance.available}</strong></td></tr>`);
        });
      });
      $("balanceRows", doc).innerHTML = rows.join("");
    }

    function renderEmployeeTable() {
      const rows = storage.read("employees").map(employee =>
        `<tr><td>${escapeHtml(employee.employeeId)}</td><td>${escapeHtml(employee.employeeName)}</td><td>${escapeHtml(employee.email)}</td><td>${escapeHtml(employee.department)}</td><td>${escapeHtml(employee.designation)}</td><td>${escapeHtml(employee.location)}</td><td>${escapeHtml(employee.role)}</td><td><button class="small-button" type="button" data-edit-employee="${escapeHtml(employee.employeeId)}">Edit</button></td></tr>`
      );
      $("employeeRows", doc).innerHTML = rows.join("");
    }

    function renderYearOptions() {
      const years = new Set();
      const currentYear = new Date().getFullYear();
      for (let year = currentYear - 1; year <= currentYear + 5; year++) years.add(year);
      storage.read("holidays").forEach(item => years.add(Number(item.year)));
      const select = $("holidayYear", doc);
      select.innerHTML = [...years].sort((a, b) => a - b).map(year =>
        `<option value="${year}">${year}</option>`
      ).join("");
      select.value = String(currentYear);
    }

    function renderHolidays() {
      const location = $("holidayLocation", doc).value;
      const year = Number($("holidayYear", doc).value);
      const items = storage.read("holidays")
        .filter(item => item.location === location && Number(item.year) === year &&
          item.applicable === "Yes" && item.status.toLowerCase() === "published")
        .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
      $("holidayList", doc).innerHTML = items.length ? items.map(item =>
        `<article class="holiday-item"><div><strong>${escapeHtml(item.holidayName)}${item.isSample ? ' <span class="sample-badge">SIMULATED SAMPLE</span>' : ""}</strong><span>${escapeHtml(item.holidayDescription)}</span><span>${escapeHtml(item.sourceApproval)}</span></div><div><strong>${escapeHtml(formatDate(item.holidayDate))}</strong><span>${escapeHtml(item.day)} · ${escapeHtml(item.status)}</span></div></article>`
      ).join("") : `<p class="empty-state">No applicable published holiday records for ${escapeHtml(location)} in ${year}.</p>`;
    }

    function renderRequests() {
      const role = $("roleSelect", doc).value;
      const employee = activeEmployee();
      const filter = $("statusFilter", doc).value;
      let requests = storage.read("requests");
      if (role === "employee") requests = requests.filter(request => request.employeeId === (employee && employee.employeeId));
      if (filter !== "all") requests = requests.filter(request => request.status === filter);
      requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const employees = storage.read("employees");
      $("requestRows", doc).innerHTML = requests.map(request => {
        const owner = employees.find(item => item.employeeId === request.employeeId);
        let decision = "";
        if (request.status === "Pending" && role === "manager") {
          decision = `<div class="row-actions"><button class="small-button approve" type="button" data-action="approve" data-id="${escapeHtml(request.requestId)}">Approve &amp; add feedback</button><button class="small-button reject" type="button" data-action="reject" data-id="${escapeHtml(request.requestId)}">Reject &amp; add feedback</button></div>`;
        } else if (request.status === "Rejected") {
          decision = `<span class="rejection-reason">${escapeHtml(request.managerFeedback || request.rejectionReason)}</span><small class="table-subtitle">Feedback by ${escapeHtml(request.decidedBy || request.rejectedBy)} · ${escapeHtml(new Date(request.decidedAt || request.rejectedAt).toLocaleString())}</small>`;
        } else if (request.status === "Approved") {
          decision = `${request.managerFeedback ? `<span class="manager-feedback">${escapeHtml(request.managerFeedback)}</span>` : "Approved"}${request.decidedAt ? `<small class="table-subtitle">Feedback by ${escapeHtml(request.decidedBy || "Manager")} · ${escapeHtml(new Date(request.decidedAt).toLocaleString())}</small>` : ""}`;
        } else if ((request.status === "Pending" || (request.status === "Approved" && storage.read("settings").allowApprovedCancellation)) &&
          (role === "employee" && request.employeeId === (employee && employee.employeeId))) {
          decision = `<button class="small-button cancel" type="button" data-action="cancel" data-id="${escapeHtml(request.requestId)}">Cancel</button>`;
        }
        return `<tr><td><strong>${escapeHtml(request.requestId)}</strong></td><td>${escapeHtml(owner ? owner.employeeName : request.employeeId)}</td><td>${escapeHtml(TYPES[request.leaveType])}</td><td>${escapeHtml(formatDate(request.startDate))} – ${escapeHtml(formatDate(request.endDate))}</td><td>${request.totalDays}</td><td><span class="status ${request.status.toLowerCase()}">${escapeHtml(request.status)}</span></td><td>${decision}</td></tr>`;
      }).join("");
      $("emptyRequests", doc).hidden = requests.length > 0;
      $("requestsHeading", doc).textContent = role === "manager" ? "All employee requests" : "My leave requests";
      $("applyPanel", doc).hidden = role === "manager";
      $("employeePanel", doc).hidden = role !== "manager";
      $("balancePanel", doc).hidden = role !== "manager";
      $("managerIdField", doc).hidden = role !== "manager";
      $("managerTools", doc).hidden = role !== "manager";
      $("viewTitle", doc).textContent = role === "manager" ? "Manager overview" : "My leave overview";
      $("viewDescription", doc).textContent = role === "manager"
        ? "Review employee requests, balances, and profile information."
        : "Apply for leave and track your requests.";
      renderStats();
    }

    function renderAll() {
      renderProfile();
      renderStats();
      renderBalances();
      const employeeView = $("roleSelect", doc).value === "employee";
      const employee = activeEmployee();
      $("holidayLocation", doc).disabled = employeeView;
      if (employeeView && employee) $("holidayLocation", doc).value = employee.location;
      renderHolidays();
      renderRequests();
      $("managerIdentifier", doc).value = storage.read("settings").managerId;
    }

    function saveLeaveRequest(event) {
      event.preventDefault();
      const formMessage = $("formMessage", doc);
      message(formMessage, "", false);
      const employee = storage.read("employees").find(item => item.employeeId === $("employeeSelect", doc).value);
      const type = $("leaveType", doc).value;
      const start = $("startDate", doc).value;
      const end = $("endDate", doc).value;
      const reason = $("leaveReason", doc).value.trim();
      if (!employee || !TYPES[type] || !isValidDate(start) || !isValidDate(end) || !reason) {
        message(formMessage, "Complete all fields using valid dates and a leave reason.", true);
        return;
      }
      if (end < start) {
        message(formMessage, "End date cannot be earlier than start date.", true);
        return;
      }
      const byYear = daysByYear(start, end);
      const totalDays = Object.values(byYear).reduce((sum, count) => sum + count, 0);
      if (!totalDays) {
        message(formMessage, "The selected dates contain no working days.", true);
        return;
      }
      if (type === "restrictedHoliday") {
        const matchingHoliday = storage.read("holidays").some(item =>
          item.location === employee.location && item.holidayDate === start);
        if (start !== end || !matchingHoliday) {
          message(formMessage, "Choose one date from the approved Restricted Holiday calendar for the employee's location.", true);
          return;
        }
      }
      for (const [year, days] of Object.entries(byYear)) {
        if (days > getBalance(employee.employeeId, type, year).available) {
          message(formMessage, `Insufficient ${TYPES[type]} balance for ${year}. Available: ${getBalance(employee.employeeId, type, year).available} day(s).`, true);
          return;
        }
      }
      const all = storage.read("requests");
      const now = new Date().toISOString();
      const request = {
        requestId: requestId(all),
        employeeId: employee.employeeId,
        leaveType: type,
        startDate: start,
        endDate: end,
        totalDays,
        daysByYear: byYear,
        reason,
        status: "Pending",
        createdAt: now
      };
      all.push(request);
      try {
        storage.write("requests", all);
      } catch (error) {
        message(formMessage, `Request was not saved: ${error.message}`, true);
        return;
      }
      $("leaveForm", doc).reset();
      $("employeeSelect", doc).value = employee.employeeId;
      message(formMessage, `Request ${request.requestId} submitted successfully.`, false);
      renderAll();
    }

    function applyBalanceChange(allBalances, employeeId, type, year, delta) {
      let record = allBalances.find(item => item.employeeId === employeeId && Number(item.leaveYear) === Number(year));
      if (!record) {
        record = {
          employeeId,
          leaveYear: Number(year),
          leaveTypes: Object.fromEntries(Store.LEAVE_TYPES.map(leaveType => [leaveType, { entitlement: 0, used: 0 }]))
        };
        allBalances.push(record);
      }
      const balance = record.leaveTypes[type];
      const next = balance.used + delta;
      if (next < 0 || (delta > 0 && next > balance.entitlement)) throw new Error(`Insufficient ${TYPES[type]} balance for ${year}.`);
      balance.used = next;
    }

    function approveRequest(id, feedback) {
      const data = currentData();
      const request = data.requests.find(item => item.requestId === id);
      if (!request || request.status !== "Pending") return false;
      if (request.balanceDeducted) throw new Error(`Request ${id} already has a balance deduction.`);
      if (!feedback || !feedback.trim()) throw new Error("Manager feedback is required for every decision.");
      const allocation = request.daysByYear || daysByYear(request.startDate, request.endDate);
      Object.entries(allocation).forEach(([year, days]) => {
        const available = getBalance(request.employeeId, request.leaveType, year).available;
        if (days > available) throw new Error(`Cannot approve: available balance for ${year} is ${available} day(s).`);
      });
      Object.entries(allocation).forEach(([year, days]) => applyBalanceChange(data.balances, request.employeeId, request.leaveType, year, days));
      request.balanceDeducted = true;
      Manager.decide(request, "Approved", feedback, storage.read("settings").managerId);
      storage.replaceAll(data);
      renderAll();
      return true;
    }

    function openDecision(id, status) {
      const request = storage.read("requests").find(item => item.requestId === id);
      if (!request || request.status !== "Pending") return;
      decisionRequest = { id, status };
      $("decisionTitle", doc).textContent = status === "Approved" ? "Approve leave request" : "Reject leave request";
      $("decisionRequestLabel", doc).textContent = `${id} · ${request.employeeId} · ${TYPES[request.leaveType]}`;
      $("managerFeedback", doc).value = "";
      $("managerFeedback", doc).placeholder = status === "Approved"
        ? "Add approval feedback or conditions for the employee"
        : "Explain why this request is being rejected";
      $("confirmDecision", doc).textContent = status === "Approved" ? "Confirm approval" : "Confirm rejection";
      $("confirmDecision", doc).classList.toggle("danger", status === "Rejected");
      message($("decisionMessage", doc), "", false);
      $("decisionDialog", doc).showModal();
      $("managerFeedback", doc).focus();
    }

    function saveDecision(event) {
      event.preventDefault();
      const feedback = $("managerFeedback", doc).value.trim();
      if (!feedback) {
        message($("decisionMessage", doc), "Feedback is required before this decision can be saved.", true);
        $("managerFeedback", doc).focus();
        return;
      }
      const data = currentData();
      const request = data.requests.find(item => item.requestId === (decisionRequest && decisionRequest.id));
      if (!request || request.status !== "Pending") {
        message($("decisionMessage", doc), "This request is no longer pending.", true);
        return;
      }
      try {
        if (decisionRequest.status === "Approved") {
          if (request.balanceDeducted) throw new Error(`Request ${request.requestId} already has a balance deduction.`);
          const allocation = request.daysByYear || daysByYear(request.startDate, request.endDate);
          Object.entries(allocation).forEach(([year, days]) => {
            const available = getBalance(request.employeeId, request.leaveType, year).available;
            if (days > available) throw new Error(`Cannot approve: available balance for ${year} is ${available} day(s).`);
          });
          Object.entries(allocation).forEach(([year, days]) => applyBalanceChange(data.balances, request.employeeId, request.leaveType, year, days));
          request.balanceDeducted = true;
        }
        Manager.decide(request, decisionRequest.status, feedback, data.settings.managerId);
        storage.replaceAll(data);
      } catch (error) {
        message($("decisionMessage", doc), `Decision was not saved: ${error.message}`, true);
        return;
      }
      $("decisionDialog", doc).close();
      decisionRequest = null;
      renderAll();
    }

    function cancelRequest(id) {
      const data = currentData();
      const request = data.requests.find(item => item.requestId === id);
      if (!request || !["Pending", "Approved"].includes(request.status)) return;
      if (request.status === "Approved" && !data.settings.allowApprovedCancellation) return;
      if (request.status === "Approved") {
        if (!request.balanceDeducted || request.balanceRestored) throw new Error(`Request ${id} cannot be restored twice.`);
        const allocation = request.daysByYear || daysByYear(request.startDate, request.endDate);
        Object.entries(allocation).forEach(([year, days]) => applyBalanceChange(data.balances, request.employeeId, request.leaveType, year, -days));
        request.balanceRestored = true;
      }
      request.status = "Cancelled";
      request.cancelledAt = new Date().toISOString();
      storage.replaceAll(data);
      renderAll();
    }

    function handleRequestAction(event) {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      try {
        if (button.dataset.action === "approve") openDecision(button.dataset.id, "Approved");
        if (button.dataset.action === "reject") openDecision(button.dataset.id, "Rejected");
        if (button.dataset.action === "cancel" && root.confirm("Cancel this leave request?")) cancelRequest(button.dataset.id);
      } catch (error) {
        message($("appMessage", doc), error.message, true);
        $("appMessage", doc).hidden = false;
      }
    }

    function saveEmployee(event) {
      event.preventDefault();
      const employee = {
        employeeId: $("employeeId", doc).value.trim(),
        employeeName: $("employeeName", doc).value.trim(),
        email: $("employeeEmail", doc).value.trim(),
        department: $("employeeDepartment", doc).value.trim(),
        designation: $("employeeDesignation", doc).value.trim(),
        location: $("employeeLocation", doc).value,
        role: $("employeeRole", doc).value
      };
      const employees = storage.read("employees");
      const existing = editingEmployeeId && employees.find(item => item.employeeId === editingEmployeeId);
      if (!employee.employeeId || !employee.employeeName || !employee.email || !employee.department || !employee.designation) {
        message($("employeeMessage", doc), "Complete all employee profile fields.", true);
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employee.email)) {
        message($("employeeMessage", doc), "Enter a valid employee email address.", true);
        return;
      }
      if (employees.some(item => item.employeeId.toLowerCase() === employee.employeeId.toLowerCase() && item.employeeId !== editingEmployeeId)) {
        message($("employeeMessage", doc), "An employee with that ID already exists.", true);
        return;
      }
      if (existing) Object.assign(existing, employee);
      else employees.push(employee);
      const allBalances = storage.read("balances");
      if (!existing) {
        allBalances.push({
          employeeId: employee.employeeId,
          leaveYear: new Date().getFullYear(),
          leaveTypes: Object.fromEntries(Store.LEAVE_TYPES.map(type => [type, { entitlement: Store.DEMO_ENTITLEMENTS[type], used: 0 }]))
        });
      }
      const data = currentData();
      data.employees = employees;
      data.balances = allBalances;
      try {
        storage.replaceAll(data);
      } catch (error) {
        message($("employeeMessage", doc), `Employee information was not saved: ${error.message}`, true);
        return;
      }
      $("employeeForm", doc).reset();
      $("employeeId", doc).disabled = false;
      $("employeeSaveButton", doc).textContent = "Add employee";
      $("employeeCancelButton", doc).hidden = true;
      editingEmployeeId = null;
      message($("employeeMessage", doc), "Employee information saved. New balances use labelled demo entitlements.", false);
      renderEmployees();
      renderAll();
    }

    function editEmployee(id) {
      const employee = storage.read("employees").find(item => item.employeeId === id);
      if (!employee) return;
      editingEmployeeId = id;
      $("employeeId", doc).value = employee.employeeId;
      $("employeeId", doc).disabled = true;
      $("employeeName", doc).value = employee.employeeName;
      $("employeeEmail", doc).value = employee.email;
      $("employeeDepartment", doc).value = employee.department;
      $("employeeDesignation", doc).value = employee.designation;
      $("employeeLocation", doc).value = employee.location;
      $("employeeRole", doc).value = employee.role;
      $("employeeSaveButton", doc).textContent = "Save employee";
      $("employeeCancelButton", doc).hidden = false;
      $("employeeName", doc).focus();
    }

    function setManagerId() {
      const managerId = $("managerIdentifier", doc).value.trim();
      if (!managerId) {
        message($("appMessage", doc), "Manager ID cannot be empty.", true);
        $("appMessage", doc).hidden = false;
        $("managerIdentifier", doc).value = storage.read("settings").managerId;
        return;
      }
      try {
        storage.write("settings", { ...storage.read("settings"), managerId });
      } catch (error) {
        message($("appMessage", doc), `Manager ID was not saved: ${error.message}`, true);
        $("appMessage", doc).hidden = false;
        return;
      }
      message($("appMessage", doc), "Manager ID saved for this browser.", false);
      $("appMessage", doc).hidden = false;
    }

    function exportBackup() {
      const data = currentData();
      const backup = {
        app: Store.APP_NAME,
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        data
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = root.URL.createObjectURL(blob);
      const anchor = doc.createElement("a");
      anchor.href = url;
      anchor.download = `leave-portal-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
      message($("appMessage", doc), "Application backup exported successfully.", false);
      $("appMessage", doc).hidden = false;
      return backup;
    }

    function exportDataCsv() {
      const csv = Manager.managerDataCsv(currentData());
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = root.URL.createObjectURL(blob);
      const anchor = doc.createElement("a");
      anchor.href = url;
      anchor.download = `leave-portal-manager-data-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
      message($("appMessage", doc), "Employee, balance, request, and holiday data exported as Excel-compatible CSV.", false);
      $("appMessage", doc).hidden = false;
      return csv;
    }

    function importHolidayCsv(file) {
      return new Promise(resolve => {
        const reader = new root.FileReader();
        reader.onerror = () => {
          message($("appMessage", doc), "Holiday CSV could not be read.", true);
          $("appMessage", doc).hidden = false;
          resolve(false);
        };
        reader.onload = () => {
          try {
            const imported = Holidays.parseHolidayCsv(String(reader.result));
            const existing = storage.read("holidays");
            const byIdentity = new Map(existing.map(item => [
              `${item.location}:${item.holidayDate}:${item.holidayName.trim().toLowerCase()}`, item
            ]));
            const additions = [];
            imported.forEach(item => {
              const identity = `${item.location}:${item.holidayDate}:${item.holidayName.trim().toLowerCase()}`;
              const found = byIdentity.get(identity);
              if (found && JSON.stringify(found) !== JSON.stringify(item)) {
                throw new Error(`Conflicting existing holiday: ${item.location}, ${item.holidayDate}, ${item.holidayName}.`);
              }
              if (!found) additions.push(item);
            });
            if (!root.confirm(`Import ${additions.length} new holiday record(s) and preserve existing calendar data?`)) {
              resolve(false);
              return;
            }
            storage.write("holidays", existing.concat(additions));
            renderYearOptions();
            renderAll();
            message($("appMessage", doc), `Holiday CSV imported. ${additions.length} new record(s) added; existing records were preserved.`, false);
            $("appMessage", doc).hidden = false;
            resolve(true);
          } catch (error) {
            message($("appMessage", doc), `Holiday import failed: ${error.message}`, true);
            $("appMessage", doc).hidden = false;
            resolve(false);
          }
        };
        try {
          reader.readAsText(file);
        } catch (error) {
          message($("appMessage", doc), `Holiday CSV could not be read: ${error.message}`, true);
          $("appMessage", doc).hidden = false;
          resolve(false);
        }
      });
    }

    function importBackup(file) {
      return new Promise(resolve => {
        const reader = new root.FileReader();
        reader.onerror = () => {
          message($("appMessage", doc), "Backup file could not be read.", true);
          $("appMessage", doc).hidden = false;
          resolve(false);
        };
        reader.onload = () => {
          try {
            const backup = JSON.parse(reader.result);
            const data = Store.validateBackup(backup);
            if (!root.confirm("Importing this backup replaces all current portal data in this browser.")) {
              resolve(false);
              return;
            }
            storage.replaceAll(data);
            renderEmployees();
            renderYearOptions();
            renderAll();
            message($("appMessage", doc), "Backup imported successfully.", false);
            $("appMessage", doc).hidden = false;
            resolve(true);
          } catch (error) {
            message($("appMessage", doc), `Import failed: ${error.message}`, true);
            $("appMessage", doc).hidden = false;
            resolve(false);
          }
        };
        try {
          reader.readAsText(file);
        } catch (error) {
          message($("appMessage", doc), `Backup file could not be read: ${error.message}`, true);
          $("appMessage", doc).hidden = false;
          resolve(false);
        }
      });
    }

    function bindEvents() {
      $("leaveForm", doc).addEventListener("submit", saveLeaveRequest);
      $("requestRows", doc).addEventListener("click", handleRequestAction);
      $("roleSelect", doc).addEventListener("change", renderAll);
      $("employeeSelect", doc).addEventListener("change", () => {
        const employee = activeEmployee();
        if (!employee) return;
        try {
          storage.write("settings", { ...storage.read("settings"), currentEmployeeId: employee.employeeId });
        } catch (error) {
          message($("appMessage", doc), `Profile selection was not saved: ${error.message}`, true);
          $("appMessage", doc).hidden = false;
          return;
        }
        $("holidayLocation", doc).value = employee.location;
        renderAll();
      });
      $("holidayLocation", doc).addEventListener("change", renderHolidays);
      $("holidayYear", doc).addEventListener("change", renderHolidays);
      $("statusFilter", doc).addEventListener("change", renderRequests);
      $("decisionForm", doc).addEventListener("submit", saveDecision);
      $("cancelDecision", doc).addEventListener("click", () => $("decisionDialog", doc).close());
      $("closeDecision", doc).addEventListener("click", () => $("decisionDialog", doc).close());
      $("managerIdentifier", doc).addEventListener("change", setManagerId);
      $("employeeForm", doc).addEventListener("submit", saveEmployee);
      $("employeeRows", doc).addEventListener("click", event => {
        const button = event.target.closest("[data-edit-employee]");
        if (button) editEmployee(button.dataset.editEmployee);
      });
      $("employeeCancelButton", doc).addEventListener("click", () => {
        editingEmployeeId = null;
        $("employeeForm", doc).reset();
        $("employeeId", doc).disabled = false;
        $("employeeSaveButton", doc).textContent = "Add employee";
        $("employeeCancelButton", doc).hidden = true;
      });
      $("backupBtn", doc).addEventListener("click", exportBackup);
      $("exportDataCsv", doc).addEventListener("click", exportDataCsv);
      $("holidayCsvInput", doc).addEventListener("change", event => {
        if (event.target.files[0]) importHolidayCsv(event.target.files[0]);
        event.target.value = "";
      });
      $("restoreInput", doc).addEventListener("change", event => {
        if (event.target.files[0]) importBackup(event.target.files[0]);
        event.target.value = "";
      });
    }

    renderEmployees();
    renderYearOptions();
    bindEvents();
    renderAll();
    return {
      approveRequest,
      cancelRequest,
      exportBackup,
      exportDataCsv,
      importHolidayCsv,
      importBackup,
      rejectRequest: saveDecision,
      renderAll,
      saveLeaveRequest,
      storage
    };
  }

  async function start(doc) {
    let holidaySeed = [];
    let holidayError = "";
    try {
      const response = await root.fetch("data/restricted-holidays.json");
      if (!response.ok) throw new Error(`Holiday data request failed with HTTP ${response.status}.`);
      holidaySeed = Store.validateHolidays(await response.json());
    } catch (error) {
      holidayError = `Could not load approved holiday data: ${error.message}`;
    }

    try {
      const app = initializeApp(doc, { holidays: holidaySeed });
      const status = $("holidayDataMessage", doc);
      if (holidayError) {
        status.textContent = `${holidayError} Existing browser records, if available, are still shown.`;
        status.classList.add("error");
      } else if (!app.storage.read("holidays").length) {
        status.textContent = "No company-approved holiday records are configured. Add the approved workbook data before using this calendar.";
      } else {
        const calendar = app.storage.read("holidays");
        status.textContent = calendar.every(item => item.isSample)
          ? "SIMULATED SAMPLE DATA — These calendar rows are not actual company holidays or HR approval. Confirm the dates with HR before relying on them."
          : "Calendar records are filtered by applicability and Published status. Verify their source/HR approval with your company.";
      }
    } catch (error) {
      const notice = $("appMessage", doc);
      message(notice, `Portal data could not be initialized: ${error.message} Export or repair the browser data before continuing.`, true);
      notice.hidden = false;
      console.error("Portal initialization failed.", error);
    }
  }

  return {
    daysBetween,
    daysByYear,
    initializeApp,
    isValidDate,
    start
  };
}));
