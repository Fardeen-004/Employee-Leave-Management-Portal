const fs = require("node:fs");
const path = require("node:path");
const Store = require("../app/js/storage.js");
const Manager = require("../app/js/manager.js");
const Holidays = require("../app/js/holidays.js");
const portal = require("../app/js/leave-management.js");

const root = path.resolve(__dirname, "..");
const sampleHoliday = {
  location: "Chennai",
  year: 2027,
  holidayName: "Company-approved example",
  holidayDate: "2027-01-14",
  day: "Thursday",
  holidayDescription: "Test fixture only; not a real company holiday.",
  applicable: "Yes",
  sourceApproval: "Test fixture only; simulated",
  status: "Published",
  isSample: true
};

function installAppDom(options = {}) {
  const html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1];
  const dialog = document.getElementById("decisionDialog");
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
  test.each(["index.html", "styles.css", "js/leave-management.js", "js/storage.js", "js/manager.js", "js/holidays.js", "data/restricted-holidays.json"])("app/%s exists", file => {
    expect(fs.existsSync(path.join(root, "app", file))).toBe(true);
  });

  test("includes the supplied Excel source and JavaScript converter wrapper", () => {
    expect(fs.existsSync(path.join(root, "data-source/restricted-holidays.xlsx"))).toBe(true);
    expect(fs.existsSync(path.join(root, "scripts/excel-to-json.js"))).toBe(true);
    const holidays = JSON.parse(fs.readFileSync(path.join(root, "app/data/restricted-holidays.json"), "utf8"));
    expect(holidays).toHaveLength(36);
    expect(holidays.every(item => item.isSample && /not an actual source or approval/.test(item.sourceApproval))).toBe(true);
  });

  test("keeps all application asset references relative to the Apache document root", () => {
    const html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
    expect(html).toContain('href="styles.css"');
    expect(html).toContain('src="js/storage.js"');
    expect(html).toContain('src="js/manager.js"');
    expect(html).toContain('src="js/holidays.js"');
    expect(html).toContain('src="js/leave-management.js"');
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

  test("adds the three missing demo profiles to the prior two-profile demo without changing saved balances", () => {
    const priorProfiles = [
      { employeeId: "EMP001", employeeName: "Sample Employee", email: "employee@example.com", department: "Engineering", designation: "Associate", location: "Chennai", role: "employee" },
      { employeeId: "EMP002", employeeName: "Sample Employee 2", email: "employee2@example.com", department: "Operations", designation: "Analyst", location: "Bangalore", role: "employee" }
    ];
    localStorage.setItem(Store.KEYS.employees, JSON.stringify(priorProfiles));
    const previousBalances = Store.create(localStorage);
    localStorage.setItem(Store.KEYS.balances, JSON.stringify(priorProfiles.map(employee => ({
      employeeId: employee.employeeId,
      leaveYear: new Date().getFullYear(),
      leaveTypes: Object.fromEntries(Store.LEAVE_TYPES.map(type => [type, { entitlement: 12, used: 2 }]))
    }))));
    localStorage.setItem(Store.KEYS.requests, "[]");
    localStorage.setItem(Store.KEYS.holidays, "[]");
    localStorage.setItem(Store.KEYS.settings, JSON.stringify({ schemaVersion: 1, currentEmployeeId: "EMP001" }));
    const data = previousBalances.initialize([]);
    expect(data.employees).toHaveLength(5);
    expect(data.employees[0].employeeName).toBe("Sample Employee");
    expect(data.balances.find(balance => balance.employeeId === "EMP001").leaveTypes.annual.used).toBe(2);
    expect(data.balances.find(balance => balance.employeeId === "EMP003").leaveTypes.annual.entitlement).toBe(12);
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

  test("seeds five fictional employee profiles on first run", () => {
    const data = Store.create(localStorage).initialize([]);
    expect(data.employees).toHaveLength(5);
    expect(data.employees.every(employee => employee.email.endsWith("@example.com"))).toBe(true);
  });

  test("normalizes legacy holiday records without treating them as approved", () => {
    const [holiday] = Store.validateHolidays([{
      location: "Chennai", name: "Legacy entry", date: "2027-01-14", year: 2027, day: "Thursday", description: ""
    }]);
    expect(holiday).toMatchObject({ holidayName: "Legacy entry", applicable: "No", status: "Review required" });
  });

  test("parses Excel-compatible holiday CSV and converts Excel serial dates", () => {
    const csv = [
      Holidays.COLUMNS.join(","),
      'Chennai,2027,Pongal,46433,"Pongal, company calendar",Yes,"Sample record — simulated HR approval; not an actual source or approval",Published'
    ].join("\r\n");
    const [holiday] = Holidays.parseHolidayCsv(csv);
    expect(holiday).toMatchObject({
      location: "Chennai",
      year: 2027,
      holidayName: "Pongal",
      holidayDate: "2027-02-15",
      holidayDescription: "Pongal, company calendar",
      isSample: true
    });
    expect(Holidays.serialToDate("46433")).toBe("2027-02-15");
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
    expect(document.getElementById("profileName").textContent).toBe("Demo Employee One");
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
    expect(document.getElementById("decisionTitle").textContent).toContain("Approve");
    document.getElementById("decisionForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(document.getElementById("decisionMessage").textContent).toContain("Feedback is required");
    document.getElementById("managerFeedback").value = "Approved. Please coordinate handover.";
    document.getElementById("decisionForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const saved = app.storage.read("requests")[0];
    expect(saved.status).toBe("Approved");
    expect(saved.balanceDeducted).toBe(true);
    expect(saved.managerFeedback).toBe("Approved. Please coordinate handover.");
    const balances = app.storage.read("balances");
    expect(balances.find(item => item.employeeId === "EMP002").leaveTypes.annual.used).toBe(2);
    expect(balances.find(item => item.employeeId === "EMP001").leaveTypes.annual.used).toBe(0);
    document.getElementById("employeeSelect").value = "EMP002";
    document.getElementById("employeeSelect").dispatchEvent(new Event("change"));
    document.getElementById("roleSelect").value = "employee";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    expect(document.getElementById("requestRows").textContent).toContain("Approved. Please coordinate handover.");
  });

  test("pending and rejected requests do not deduct leave; rejection feedback and manager metadata are saved", () => {
    const app = installAppDom();
    const request = submitRequest()[0];
    expect(app.storage.read("balances")[0].leaveTypes.annual.used).toBe(0);
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    document.getElementById("managerIdentifier").value = "MGR-77";
    document.getElementById("managerIdentifier").dispatchEvent(new Event("change"));
    document.querySelector(`[data-action="reject"][data-id="${request.requestId}"]`).click();
    const form = document.getElementById("decisionForm");
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(document.getElementById("decisionMessage").textContent).toContain("Feedback is required");
    expect(app.storage.read("requests")[0].status).toBe("Pending");

    document.getElementById("managerFeedback").value = "Coverage is not available on those dates.";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const rejected = app.storage.read("requests")[0];
    expect(rejected).toMatchObject({
      status: "Rejected",
      rejectionReason: "Coverage is not available on those dates.",
      managerFeedback: "Coverage is not available on those dates.",
      rejectedBy: "MGR-77"
    });
    expect(Date.parse(rejected.rejectedAt)).not.toBeNaN();
    expect(document.getElementById("requestRows").textContent).toContain(rejected.rejectionReason);
    expect(app.storage.read("balances")[0].leaveTypes.annual.used).toBe(0);
    document.getElementById("roleSelect").value = "employee";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    expect(document.getElementById("requestRows").textContent).toContain(rejected.managerFeedback);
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
    expect(() => Manager.decide(request, "Approved", "Okay", "MGR-1")).not.toThrow();
    request.status = "Pending";
    expect(() => app.approveRequest(request.requestId, "Approved.")).toThrow("Cannot approve");
    expect(app.storage.read("requests")[0].status).toBe("Pending");
  });

  test("cancelling an approved request restores balance only when policy explicitly permits it", () => {
    const app = installAppDom();
    const request = submitRequest()[0];
    app.approveRequest(request.requestId, "Approved for demo.");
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
      employeeId: "EMP006", employeeName: "Jordan Lee", employeeEmail: "jordan@example.com",
      employeeDepartment: "People", employeeDesignation: "Coordinator", employeeLocation: "Pune", employeeRole: "employee"
    };
    Object.entries(fields).forEach(([id, value]) => { document.getElementById(id).value = value; });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(app.storage.read("employees").some(item => item.employeeId === "EMP006")).toBe(true);
    expect(app.storage.read("balances").find(item => item.employeeId === "EMP001").leaveTypes.annual.used).toBe(0);
    expect(document.getElementById("employeeRows").textContent).toContain("jordan@example.com");
    document.querySelector('[data-edit-employee="EMP006"]').click();
    document.getElementById("employeeDesignation").value = "HR Partner";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(app.storage.read("employees").find(item => item.employeeId === "EMP006").designation).toBe("HR Partner");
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

  test("sample calendar entries display their simulated HR notice", () => {
    installAppDom({ holidays: [sampleHoliday] });
    document.getElementById("holidayYear").value = "2027";
    document.getElementById("holidayYear").dispatchEvent(new Event("change"));
    expect(document.getElementById("holidayList").textContent).toContain("SIMULATED SAMPLE");
    expect(document.getElementById("holidayList").textContent).toContain("simulated");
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

  test("manager can upload a CSV calendar without replacing existing holiday records", async () => {
    const app = installAppDom({ holidays: [sampleHoliday] });
    document.getElementById("roleSelect").value = "manager";
    document.getElementById("roleSelect").dispatchEvent(new Event("change"));
    const csv = [
      Holidays.COLUMNS.join(","),
      'Pune,2027,New Year,46583,"New Year holiday",Yes,"Sample record — simulated HR approval; not an actual source or approval",Published'
    ].join("\n");
    const uploaded = await app.importHolidayCsv(new File([csv], "holidays.csv", { type: "text/csv" }));
    expect(uploaded).toBe(true);
    expect(app.storage.read("holidays")).toHaveLength(2);
    expect(app.storage.read("holidays").some(holiday => holiday.holidayDate === "2027-07-15")).toBe(true);
  });

  test("backup export includes each storage section and import validates before replacing data", () => {
    const app = installAppDom();
    const backup = app.exportBackup();
    expect(Object.keys(backup.data)).toEqual(["employees", "requests", "balances", "holidays", "settings"]);
    expect(() => Store.validateBackup(backup)).not.toThrow();
    expect(() => Store.validateBackup({ app: Store.APP_NAME, schemaVersion: 1, data: { ...backup.data, requests: [{}] } }))
      .toThrow("Request ID");
  });

  test("manager can export an Excel-compatible CSV containing saved decision feedback", () => {
    const app = installAppDom({ holidays: [sampleHoliday] });
    const request = submitRequest()[0];
    app.approveRequest(request.requestId, "Approved with handover feedback.");
    const csv = app.exportDataCsv();
    expect(csv).toContain("Record Type");
    expect(csv).toContain("Employee");
    expect(csv).toContain("Balance");
    expect(csv).toContain("Leave request");
    expect(csv).toContain("Restricted holiday");
    expect(csv).toContain("Manager Feedback");
    expect(csv).toContain("Approved with handover feedback.");
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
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
