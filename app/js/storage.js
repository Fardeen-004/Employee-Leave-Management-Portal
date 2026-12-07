(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LeavePortalStorage = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const KEYS = Object.freeze({
    employees: "itg_employees",
    requests: "itg_leave_requests",
    balances: "itg_leave_balances",
    holidays: "itg_restricted_holidays",
    settings: "itg_settings"
  });
  const LOCATIONS = Object.freeze(["Chennai", "Bangalore", "Coimbatore", "Mumbai", "Noida", "Pune"]);
  const LEAVE_TYPES = Object.freeze(["annual", "casual", "sick", "restrictedHoliday"]);
  const STATUSES = Object.freeze(["Pending", "Approved", "Rejected", "Cancelled"]);
  const DEMO_ENTITLEMENTS = Object.freeze({ annual: 12, casual: 6, sick: 6, restrictedHoliday: 2 });
  const APP_NAME = "ITTechGenie Leave Portal";

  function fail(message) {
    throw new Error(message);
  }

  function requireString(value, label) {
    if (typeof value !== "string" || !value.trim()) fail(`${label} must be a non-empty string.`);
  }

  function isDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function uniqueBy(items, key, label) {
    const seen = new Set();
    items.forEach(item => {
      const value = key(item);
      if (seen.has(value)) fail(`Duplicate ${label}: ${value}.`);
      seen.add(value);
    });
  }

  function validateEmployees(value) {
    if (!Array.isArray(value)) fail("Employees must be a list.");
    value.forEach(employee => {
      requireString(employee.employeeId, "Employee ID");
      requireString(employee.employeeName, "Employee name");
      requireString(employee.email, "Employee email");
      requireString(employee.department, "Department");
      requireString(employee.designation, "Designation");
      requireString(employee.location, "Location");
      requireString(employee.role, "Role");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employee.email.trim())) fail(`Invalid employee email: ${employee.email}.`);
      if (!LOCATIONS.includes(employee.location)) fail(`Unsupported employee location: ${employee.location}.`);
      if (!["employee", "manager"].includes(employee.role)) fail(`Unsupported employee role: ${employee.role}.`);
    });
    uniqueBy(value, employee => employee.employeeId.trim().toLowerCase(), "employee ID");
    return value;
  }

  function validateBalances(value) {
    if (!Array.isArray(value)) fail("Leave balances must be a list.");
    value.forEach(record => {
      requireString(record.employeeId, "Balance employee ID");
      if (!Number.isInteger(Number(record.leaveYear)) || Number(record.leaveYear) < 1900) fail("Leave balance year is invalid.");
      if (!record.leaveTypes || typeof record.leaveTypes !== "object" || Array.isArray(record.leaveTypes)) fail("Leave balance types are invalid.");
      LEAVE_TYPES.forEach(type => {
        const balance = record.leaveTypes[type];
        if (!balance || !Number.isFinite(Number(balance.entitlement)) || Number(balance.entitlement) < 0 ||
            !Number.isFinite(Number(balance.used)) || Number(balance.used) < 0) {
          fail(`Invalid ${type} balance for ${record.employeeId}.`);
        }
      });
    });
    uniqueBy(value, record => `${record.employeeId}:${record.leaveYear}`, "employee/year balance");
    return value;
  }

  function validateRequests(value) {
    if (!Array.isArray(value)) fail("Leave requests must be a list.");
    value.forEach(request => {
      requireString(request.requestId, "Request ID");
      requireString(request.employeeId, "Request employee ID");
      requireString(request.leaveType, "Request leave type");
      if (!LEAVE_TYPES.includes(request.leaveType)) fail(`Unsupported request leave type: ${request.leaveType}.`);
      if (!isDate(request.startDate) || !isDate(request.endDate) || request.endDate < request.startDate) fail(`Invalid dates for request ${request.requestId}.`);
      if (!Number.isInteger(request.totalDays) || request.totalDays < 1) fail(`Invalid day count for request ${request.requestId}.`);
      requireString(request.reason, "Request reason");
      requireString(request.createdAt, "Request creation timestamp");
      if (Number.isNaN(Date.parse(request.createdAt))) fail(`Invalid creation timestamp for request ${request.requestId}.`);
      if (request.daysByYear !== undefined) {
        if (!request.daysByYear || typeof request.daysByYear !== "object" || Array.isArray(request.daysByYear)) fail(`Invalid yearly day allocation for request ${request.requestId}.`);
        const allocations = Object.entries(request.daysByYear);
        if (!allocations.length || allocations.some(([year, days]) => !/^\d{4}$/.test(year) || Number(year) < 1900 || !Number.isInteger(days) || days < 1) ||
            allocations.reduce((sum, [, days]) => sum + days, 0) !== request.totalDays) {
          fail(`Invalid yearly day allocation for request ${request.requestId}.`);
        }
      }
      if (!STATUSES.includes(request.status)) fail(`Invalid status for request ${request.requestId}.`);
      if (request.status === "Rejected") {
        requireString(request.rejectionReason, "Rejection reason");
        requireString(request.rejectedBy, "Rejecting manager ID");
        if (!request.rejectedAt || Number.isNaN(Date.parse(request.rejectedAt))) fail(`Invalid rejection timestamp for request ${request.requestId}.`);
      }
      if (request.managerFeedback !== undefined && typeof request.managerFeedback !== "string") fail(`Invalid manager feedback for request ${request.requestId}.`);
      if (request.decidedBy !== undefined) requireString(request.decidedBy, "Decision manager ID");
      if (request.decidedAt !== undefined && Number.isNaN(Date.parse(request.decidedAt))) fail(`Invalid decision timestamp for request ${request.requestId}.`);
    });
    uniqueBy(value, request => request.requestId, "request ID");
    return value;
  }

  function validateHolidays(value) {
    if (!Array.isArray(value)) fail("Restricted holidays must be a list.");
    const normalized = value.map(holiday => {
      if (!holiday || typeof holiday !== "object" || Array.isArray(holiday)) fail("Holiday record must be an object.");
      const legacy = !holiday.holidayName;
      const holidayName = legacy ? holiday.name : holiday.holidayName;
      const holidayDate = legacy ? holiday.date : holiday.holidayDate;
      const holidayDescription = legacy ? (holiday.description || "") : holiday.holidayDescription;
      const record = {
        location: holiday.location,
        year: Number(holiday.year || String(holidayDate || "").slice(0, 4)),
        holidayName,
        holidayDate,
        day: holiday.day || (isDate(holidayDate) ? new Date(`${holidayDate}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }) : ""),
        holidayDescription: holidayDescription || "",
        applicable: holiday.applicable || (legacy ? "No" : ""),
        sourceApproval: holiday.sourceApproval || (legacy ? "Existing browser entry; HR source/approval requires review." : ""),
        status: holiday.status || (legacy ? "Review required" : ""),
        isSample: typeof holiday.isSample === "boolean" ? holiday.isSample : false
      };
      requireString(record.location, "Holiday location");
      requireString(record.holidayName, "Holiday name");
      requireString(record.holidayDate, "Holiday date");
      if (!LOCATIONS.includes(record.location)) fail(`Unsupported holiday location: ${record.location}.`);
      if (!isDate(record.holidayDate)) fail(`Invalid holiday date: ${record.holidayDate}.`);
      if (Number(record.year) !== Number(record.holidayDate.slice(0, 4))) fail(`Holiday year does not match ${record.holidayDate}.`);
      requireString(record.day, "Holiday day");
      if (typeof record.holidayDescription !== "string") fail("Holiday description must be text.");
      if (!["Yes", "No"].includes(record.applicable)) fail("Holiday applicability must be Yes or No.");
      requireString(record.sourceApproval, "Holiday source / HR approval");
      requireString(record.status, "Holiday status");
      if (typeof record.isSample !== "boolean") fail("Holiday sample marker must be true or false.");
      return record;
    });
    uniqueBy(normalized, holiday => `${holiday.location}:${holiday.holidayDate}:${holiday.holidayName.trim().toLowerCase()}`, "holiday");
    return normalized;
  }

  function validateSettings(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("Application settings are invalid.");
    requireString(value.currentEmployeeId, "Current employee ID");
    requireString(value.managerId, "Manager ID");
    if (typeof value.allowApprovedCancellation !== "boolean") fail("Approved-cancellation setting must be true or false.");
    return value;
  }

  function validateData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) fail("Application data is missing.");
    validateEmployees(data.employees);
    validateRequests(data.requests);
    validateBalances(data.balances);
    data.holidays = validateHolidays(data.holidays);
    validateSettings(data.settings);
    const employeeIds = new Set(data.employees.map(employee => employee.employeeId));
    data.requests.forEach(request => {
      if (!employeeIds.has(request.employeeId)) fail(`Request ${request.requestId} references an unknown employee.`);
    });
    data.balances.forEach(balance => {
      if (!employeeIds.has(balance.employeeId)) fail(`Balance references an unknown employee: ${balance.employeeId}.`);
    });
    if (data.employees.length && !employeeIds.has(data.settings.currentEmployeeId)) fail("Current employee is not in the employee list.");
    return data;
  }

  function validateBackup(backup) {
    if (!backup || backup.app !== APP_NAME || backup.schemaVersion !== 1) fail("Unsupported or invalid portal backup.");
    validateData(backup.data);
    return backup.data;
  }

  function defaultEmployees() {
    return [
      { employeeId: "EMP001", employeeName: "Demo Employee One", email: "employee001@example.com", department: "Engineering", designation: "Associate", location: "Chennai", role: "employee" },
      { employeeId: "EMP002", employeeName: "Demo Employee Two", email: "employee002@example.com", department: "Operations", designation: "Analyst", location: "Bangalore", role: "employee" },
      { employeeId: "EMP003", employeeName: "Demo Employee Three", email: "employee003@example.com", department: "Finance", designation: "Accountant", location: "Coimbatore", role: "employee" },
      { employeeId: "EMP004", employeeName: "Demo Employee Four", email: "employee004@example.com", department: "Human Resources", designation: "Coordinator", location: "Mumbai", role: "employee" },
      { employeeId: "EMP005", employeeName: "Demo Employee Five", email: "employee005@example.com", department: "Information Technology", designation: "Support Engineer", location: "Pune", role: "employee" }
    ];
  }

  function defaultBalances(employees, year) {
    return employees.map(employee => ({
      employeeId: employee.employeeId,
      leaveYear: year,
      leaveTypes: Object.fromEntries(LEAVE_TYPES.map(type => [type, { entitlement: DEMO_ENTITLEMENTS[type], used: 0 }]))
    }));
  }

  function create(storage) {
    const target = storage || (typeof globalThis !== "undefined" ? globalThis.localStorage : null);
    if (!target) fail("Browser Local Storage is unavailable.");

    function read(name) {
      const key = KEYS[name];
      if (!key) fail(`Unknown application storage section: ${name}.`);
      const raw = target.getItem(key);
      if (raw === null) return null;
      let value;
      try {
        value = JSON.parse(raw);
      } catch (error) {
        throw new Error(`Saved ${name} data is corrupted: ${error.message}`);
      }
      const validators = {
        employees: validateEmployees,
        requests: validateRequests,
        balances: validateBalances,
        holidays: validateHolidays,
        settings: validateSettings
      };
      return validators[name](value);
    }

    function write(name, value) {
      const key = KEYS[name];
      if (!key) fail(`Unknown application storage section: ${name}.`);
      const validators = {
        employees: validateEmployees,
        requests: validateRequests,
        balances: validateBalances,
        holidays: validateHolidays,
        settings: validateSettings
      };
      value = validators[name](value);
      target.setItem(key, JSON.stringify(value));
    }

    function replaceAll(data) {
      validateData(data);
      const serialized = Object.fromEntries(Object.entries(KEYS).map(([name, key]) => [key, target.getItem(key)]));
      try {
        Object.entries(KEYS).forEach(([name, key]) => target.setItem(key, JSON.stringify(data[name])));
      } catch (error) {
        Object.entries(serialized).forEach(([key, oldValue]) => {
          try {
            if (oldValue === null) target.removeItem(key);
            else target.setItem(key, oldValue);
          } catch (restoreError) {
            console.error("Could not roll back partially imported Local Storage data.", restoreError);
          }
        });
        throw new Error(`Could not replace application data: ${error.message}`);
      }
    }

    function initialize(holidaySeed) {
      const year = new Date().getFullYear();
      const defaults = {
        employees: defaultEmployees(),
        requests: [],
        balances: defaultBalances(defaultEmployees(), year),
        holidays: holidaySeed || [],
        settings: { schemaVersion: 1, currentEmployeeId: "EMP001", managerId: "MANAGER001", allowApprovedCancellation: false }
      };
      Object.keys(KEYS).forEach(name => {
        if (target.getItem(KEYS[name]) === null) write(name, defaults[name]);
        else if (name === "settings") {
          let savedSettings;
          try {
            savedSettings = JSON.parse(target.getItem(KEYS[name]));
          } catch (error) {
            throw new Error(`Saved settings data is corrupted: ${error.message}`);
          }
          if (!savedSettings || typeof savedSettings !== "object" || Array.isArray(savedSettings)) fail("Saved settings data is invalid.");
          const migratedSettings = {
            ...savedSettings,
            managerId: Object.prototype.hasOwnProperty.call(savedSettings, "managerId") ? savedSettings.managerId : defaults.settings.managerId,
            allowApprovedCancellation: typeof savedSettings.allowApprovedCancellation === "boolean"
              ? savedSettings.allowApprovedCancellation
              : defaults.settings.allowApprovedCancellation
          };
          if (JSON.stringify(savedSettings) !== JSON.stringify(migratedSettings)) write(name, migratedSettings);
          else read(name);
        } else read(name);
      });
      const currentEmployees = read("employees");
      const legacyDemo = currentEmployees.some(employee =>
        employee.employeeId === "EMP001" && employee.email === "employee@example.com") &&
        currentEmployees.some(employee => employee.employeeId === "EMP002" && employee.email === "employee2@example.com");
      if (legacyDemo) {
        const knownIds = new Set(currentEmployees.map(employee => employee.employeeId));
        const additionalEmployees = defaultEmployees().filter(employee =>
          Number(employee.employeeId.slice(-3)) >= 3 && !knownIds.has(employee.employeeId));
        if (additionalEmployees.length) {
          write("employees", currentEmployees.concat(additionalEmployees));
          const currentBalances = read("balances");
          currentBalances.push(...defaultBalances(additionalEmployees, year));
          write("balances", currentBalances);
        }
      }
      return getAll();
    }

    function getAll() {
      const data = Object.fromEntries(Object.keys(KEYS).map(name => [name, read(name)]));
      return validateData(data);
    }

    return { read, write, initialize, getAll, replaceAll };
  }

  return {
    APP_NAME,
    DEMO_ENTITLEMENTS,
    KEYS,
    LEAVE_TYPES,
    LOCATIONS,
    STATUSES,
    create,
    validateBackup,
    validateData,
    validateHolidays
  };
}));
