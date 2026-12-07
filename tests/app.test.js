const fs = require("node:fs");
const path = require("node:path");
const Store = require("../app/storage.js");
const portal = require("../app/app.js");

const root = path.resolve(__dirname, "..");
const sampleHoliday = {
  location: "Chennai",
  holidayName: "Company-approved example",
  holidayDate: "2027-01-14",
  day: "Thursday",
  description: "Test fixture only; not a real company holiday.",
  year: 2027
};

function installAppDom(options = {}) {
  const html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1];
  const dialog = document.getElementById("rejectDialog");
  dialog.showModal = jest.fn(() => { dialog.open = true; });
  dialog.close = jest.fn(() => { dialog.open = false; });
  window.confirm = jest.fn(() => true);
  window.URL.createObjectURL = jest.fn(() => "blob:test-backup");
  window.URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return portal.initializeApp(document, options);
}

function submitRequest(overrides = {}) {
  const values = {
    employeeId: "EMP001",
    leaveType: "annual",
    startDate: "2026-12-10",
    endDate: "2026-12-11",
    reason: "Family event",
    ...overrides
  };
  const form = document.getElementById("leaveForm");
  document.getElementById("employeeSelect").value = values.employeeId;
  document.getElementById("leaveType").value = values.leaveType;
  document.getElementById("startDate").value = values.startDate;
  document.getElementById("endDate").value = values.endDate;
  document.getElementById("leaveReason").value = values.reason;
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  return JSON.parse(localStorage.getItem(Store.KEYS.requests));
}

describe("project files", () => {
  test.each(["index.html", "styles.css", "app.js", "storage.js", "data/restricted-holidays.json"])("app/%s exists", file => {
    expect(fs.existsSync(path.join(root, "app", file))).toBe(true);
  });

  test("keeps all application asset references relative to the Apache document root", () => {
    const html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
    expect(html).toContain('href="styles.css"');
    expect(html).toContain('src="storage.js"');
    expect(html).toContain('src="app.js"');
  });
});

describe("reusable Local Storage module", () => {
  beforeEach(() => localStorage.clear());

  test("initializes separate data keys with explicitly labelled demo balances", () => {
    const storage = Store.create(localStorage);
    storage.initialize([]);
    expect(Object.values(Store.KEYS).map(key => localStorage.getItem(key))).toEqual(expect.arrayContaining([expect.any(String)]));
    expect(storage.read("balances")[0].leaveTypes.annual).toEqual({ entitlement: 12, used: 0 });
    expect(storage.read("settings").allowApprovedCancellation).toBe(false);
  });

  test("preserves existing records and migrates only missing settings fields", () => {
    const priorEmployee = {
      employeeId: "EMP001", employeeName: "Saved Employee", email: "saved@example.com",
      department: "Engineering", designation: "Lead", location: "Chennai", role: "employee"
    };
    localStorage.setItem(Store.KEYS.employees, JSON.stringify([priorEmployee]));
    localStorage.setItem(Store.KEYS.balances, JSON.stringify([{
      employeeId: "EMP001", leaveYear: new Date().getFullYear(),
      leaveTypes: Object.fromEntries(Store.LEAVE_TYPES.map(type => [type, { entitlement: 8, used: 1 }]))
    }]));
    localStorage.setItem(Store.KEYS.requests, "[]");
    localStorage.setItem(Store.KEYS.holidays, "[]");
    localStorage.setItem(Store.KEYS.settings, JSON.stringify({ schemaVersion: 1, currentEmployeeId: "EMP001" }));

    const data = Store.create(localStorage).initialize([]);
    expect(data.employees).toEqual([priorEmployee]);
    expect(data.balances[0].leaveTypes.annual).toEqual({ entitlement: 8, used: 1 });
    expect(data.settings.currentEmployeeId).toBe("EMP001");
    expect(data.settings.managerId).toBe("MANAGER001");
  });

  test("reports corrupted storage instead of silently replacing it", () => {
    localStorage.setItem(Store.KEYS.requests, "{broken");
    expect(() => Store.create(localStorage).initialize([])).toThrow("Saved requests data is corrupted");
    expect(localStorage.getItem(Store.KEYS.requests)).toBe("{broken");
  });

  test("rejects duplicate entities and malformed imported backup data", () => {
    const storage = Store.create(localStorage);
    const data = storage.initialize([]);
    const backup = { app: Store.APP_NAME, schemaVersion: 1, data };
    expect(Store.validateBackup(backup)).toEqual(data);
    expect(() => Store.validateBackup({ ...backup, data: { ...data, employees: [data.employees[0], data.employees[0]] } }))
      .toThrow("Duplicate employee ID");
  });
});

describe("employee and manager leave workflows", () => {
  afterEach(() => jest.restoreAllMocks());

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    delete document.__leavePortalInitialized;
  });

  test("displays the employee profile and all leave balance totals", () => {
    installAppDom();
    expect(document.getElementById("profileName").textContent).toBe("Sample Employee");
    expect(document.getElementById("profileMeta").textContent).toContain("Engineering");
    expect(document.getElementById("profileMeta").textContent).toContain("Chennai");
    expect(document.getElementById("annualAvailable").textContent).toBe("12");
    expect(document.getElementById("annualMeta").textContent).toContain("0 used");
    expect(document.getElementById("restrictedHolidayAvailable").textContent).toBe("2");
  });

  test("employee submits a pending request and manager sees it", () => {
    installAppDom();
    const requests = submitRequest();
    expect(requests).toHaveLength(1);
    expect(requests[0].status).toBe("Pending");
    expect(document.getElementById("requestRows").textContent).toContain(requests[0].requestId);
    expect(document.getElementById("pendingCount").textContent).toBe("1");
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    expect(document.getElementById("requestRows").textContent).toContain("Approve");
    expect(document.getElementById("employeePanel").hidden).toBe(false);
  });

  test("request IDs remain unique when generated at the same time with the same random value", () => {
    installAppDom();
    jest.spyOn(Date, "now").mockReturnValue(1760000000000);
    jest.spyOn(Math, "random").mockReturnValue(0.25);
    submitRequest();
    const requests = submitRequest();
    expect(requests[0].requestId).not.toBe(requests[1].requestId);
    expect(requests[1].requestId).toBe(`${requests[0].requestId}-1`);
  });

  test("manager approval deducts the correct employee balance once", () => {
    const app = installAppDom();
    const request = submitRequest({ employeeId: "EMP002" })[0];
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    document.querySelector(`[data-action="approve"][data-id="${request.requestId}"]`).click();
    expect(app.approveRequest(request.requestId)).toBe(false);
    const saved = app.storage.read("requests")[0];
    expect(saved.status).toBe("Approved");
    expect(saved.balanceDeducted).toBe(true);
    const balances = app.storage.read("balances");
    expect(balances.find(item => item.employeeId === "EMP002").leaveTypes.annual.used).toBe(2);
    expect(balances.find(item => item.employeeId === "EMP001").leaveTypes.annual.used).toBe(0);
  });

  test("pending and rejected requests do not deduct leave; rejection requires a reason and saves manager metadata", () => {
    const app = installAppDom();
    const request = submitRequest()[0];
    expect(app.storage.read("balances")[0].leaveTypes.annual.used).toBe(0);
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    document.getElementById("managerIdentifier").value = "MGR-77";
    document.getElementById("managerIdentifier").dispatchEvent(new Event("change"));
    document.querySelector(`[data-action="reject"][data-id="${request.requestId}"]`).click();
    const form = document.getElementById("rejectForm");
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(document.getElementById("rejectMessage").textContent).toContain("required");
    expect(app.storage.read("requests")[0].status).toBe("Pending");

    document.getElementById("rejectionReason").value = "Coverage is not available on those dates.";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const rejected = app.storage.read("requests")[0];
    expect(rejected).toMatchObject({
      status: "Rejected",
      rejectionReason: "Coverage is not available on those dates.",
      rejectedBy: "MGR-77"
    });
    expect(Date.parse(rejected.rejectedAt)).not.toBeNaN();
    expect(document.getElementById("requestRows").textContent).toContain(rejected.rejectionReason);
    expect(app.storage.read("balances")[0].leaveTypes.annual.used).toBe(0);
  });

  test("prevents requests and approvals from exceeding available balance", () => {
    const app = installAppDom();
    const requests = submitRequest({ startDate: "2026-12-01", endDate: "2026-12-25" });
    expect(requests).toHaveLength(0);
    expect(document.getElementById("formMessage").textContent).toContain("Insufficient");
    const request = {
      requestId: "oversized", employeeId: "EMP001", leaveType: "annual",
      startDate: "2026-12-01", endDate: "2026-12-25", totalDays: 19, reason: "Test",
      status: "Pending", createdAt: new Date().toISOString()
    };
    app.storage.write("requests", [request]);
    expect(() => app.approveRequest(request.requestId)).toThrow("Cannot approve");
    expect(app.storage.read("requests")[0].status).toBe("Pending");
  });

  test("cancelling an approved request restores balance only when policy explicitly permits it", () => {
    const app = installAppDom();
    const request = submitRequest()[0];
    app.approveRequest(request.requestId);
    expect(() => app.cancelRequest(request.requestId)).not.toThrow();
    expect(app.storage.read("requests")[0].status).toBe("Approved");
    app.storage.write("settings", { ...app.storage.read("settings"), allowApprovedCancellation: true });
    app.cancelRequest(request.requestId);
    expect(app.storage.read("requests")[0].status).toBe("Cancelled");
    expect(app.storage.read("requests")[0].balanceRestored).toBe(true);
    expect(app.storage.read("balances")[0].leaveTypes.annual.used).toBe(0);
    expect(() => app.cancelRequest(request.requestId)).not.toThrow();
  });

  test("employee profile management validates IDs and preserves existing balances", () => {
    const app = installAppDom();
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    const form = document.getElementById("employeeForm");
    const fields = {
      employeeId: "EMP003", employeeName: "Jordan Lee", employeeEmail: "jordan@example.com",
      employeeDepartment: "People", employeeDesignation: "Coordinator", employeeLocation: "Pune", employeeRole: "employee"
    };
    Object.entries(fields).forEach(([id, value]) => { document.getElementById(id).value = value; });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(app.storage.read("employees").some(item => item.employeeId === "EMP003")).toBe(true);
    expect(app.storage.read("balances").find(item => item.employeeId === "EMP001").leaveTypes.annual.used).toBe(0);
    expect(document.getElementById("employeeRows").textContent).toContain("jordan@example.com");
    document.querySelector('[data-edit-employee="EMP003"]').click();
    document.getElementById("employeeDesignation").value = "HR Partner";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(app.storage.read("employees").find(item => item.employeeId === "EMP003").designation).toBe("HR Partner");
  });

  test("restricted holidays are location-scoped and filtered by year", () => {
    installAppDom({ holidays: [sampleHoliday] });
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    document.getElementById("holidayYear").value = "2027";
    document.getElementById("holidayYear").dispatchEvent(new Event("change"));
    expect(document.getElementById("holidayList").textContent).toContain(sampleHoliday.holidayName);
    document.getElementById("holidayLocation").value = "Bangalore";
    document.getElementById("holidayLocation").dispatchEvent(new Event("change"));
    expect(document.getElementById("holidayList").textContent).not.toContain(sampleHoliday.holidayName);
    document.getElementById("holidayLocation").value = "Chennai";
    document.getElementById("holidayYear").value = "2028";
    document.getElementById("holidayYear").dispatchEvent(new Event("change"));
    expect(document.getElementById("holidayList").textContent).not.toContain(sampleHoliday.holidayName);
  });

  test("employee holiday location follows the selected employee's assigned office", () => {
    installAppDom({ holidays: [sampleHoliday] });
    const location = document.getElementById("holidayLocation");
    expect(location.disabled).toBe(true);
    expect(location.value).toBe("Chennai");
    document.getElementById("employeeSelect").value = "EMP002";
    document.getElementById("employeeSelect").dispatchEvent(new Event("change"));
    expect(location.value).toBe("Bangalore");
    expect(location.disabled).toBe(true);
    expect(document.getElementById("holidayList").textContent).not.toContain(sampleHoliday.holidayName);
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    expect(location.disabled).toBe(false);
  });

  test("restricted-holiday requests must match the employee location and exact approved date", () => {
    const app = installAppDom({ holidays: [sampleHoliday] });
    const balances = app.storage.read("balances");
    balances.push({
      employeeId: "EMP001", leaveYear: 2027,
      leaveTypes: Object.fromEntries(Store.LEAVE_TYPES.map(type => [type, { entitlement: 2, used: 0 }]))
    });
    app.storage.write("balances", balances);
    expect(submitRequest({
      leaveType: "restrictedHoliday", startDate: sampleHoliday.holidayDate,
      endDate: sampleHoliday.holidayDate, reason: "Personal observance"
    })).toHaveLength(1);
    expect(submitRequest({
      employeeId: "EMP002", leaveType: "restrictedHoliday", startDate: sampleHoliday.holidayDate,
      endDate: sampleHoliday.holidayDate, reason: "Personal observance"
    })).toHaveLength(1);
    expect(document.getElementById("formMessage").textContent).toContain("employee's location");
  });

  test("backup export includes each storage section and import validates before replacing data", () => {
    const app = installAppDom();
    const backup = app.exportBackup();
    expect(Object.keys(backup.data)).toEqual(["employees", "requests", "balances", "holidays", "settings"]);
    expect(() => Store.validateBackup(backup)).not.toThrow();
    expect(() => Store.validateBackup({ app: Store.APP_NAME, schemaVersion: 1, data: { ...backup.data, requests: [{}] } }))
      .toThrow("Request ID");
  });

  test("a declined backup import leaves existing application data unchanged", async () => {
    const app = installAppDom();
    submitRequest();
    const original = app.storage.getAll();
    const backup = { app: Store.APP_NAME, schemaVersion: 1, data: original };
    window.confirm.mockReturnValue(false);
    await app.importBackup(new File([JSON.stringify(backup)], "backup.json", { type: "application/json" }));
    expect(app.storage.getAll()).toEqual(original);
  });

  test("a confirmed valid backup replaces data and reports success", async () => {
    const app = installAppDom();
    const backup = app.exportBackup();
    backup.data.settings.managerId = "MGR-RESTORED";
    await app.importBackup(new File([JSON.stringify(backup)], "backup.json", { type: "application/json" }));
    expect(app.storage.read("settings").managerId).toBe("MGR-RESTORED");
    expect(document.getElementById("appMessage").textContent).toContain("imported successfully");
  });

  test("invalid backup imports report errors and preserve the existing data", async () => {
    const app = installAppDom();
    const original = app.storage.getAll();
    await app.importBackup(new File(["{}"], "invalid.json", { type: "application/json" }));
    expect(app.storage.getAll()).toEqual(original);
    expect(document.getElementById("appMessage").textContent).toContain("Import failed");
  });

  test("invalid leave dates are rejected without saving a request", () => {
    installAppDom();
    submitRequest({ startDate: "2026-12-12", endDate: "2026-12-10" });
    expect(document.getElementById("formMessage").textContent).toContain("earlier");
    expect(localStorage.getItem(Store.KEYS.requests)).toBe("[]");
  });
});
