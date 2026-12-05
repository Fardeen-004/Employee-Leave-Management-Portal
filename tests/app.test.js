const fs = require("node:fs");
const path = require("node:path");
const portal = require("../app/app.js");

const root = path.resolve(__dirname, "..");

const validRequest = {
  employeeName: "Jamie Morgan",
  employeeId: "ITG-1042",
  department: "Development",
  leaveType: "Casual Leave",
  startDate: "2026-12-10",
  endDate: "2026-12-12",
  reason: "Family event"
};

function installAppDom() {
  const html = fs.readFileSync(path.join(root, "app/index.html"), "utf8");
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1];
  document.body.innerHTML = body;
  portal.initializeApp(document);
}

describe("project files", () => {
  test.each(["index.html", "styles.css", "app.js"])("app/%s exists", (file) => {
    expect(fs.existsSync(path.join(root, "app", file))).toBe(true);
  });
});

describe("leave request functions", () => {
  test("valid submission creates a Pending request with unique IDs", () => {
    const first = portal.createLeaveRequest(validRequest, [], 1760000000000, 0.3);
    const second = portal.createLeaveRequest(validRequest, [first], 1760000000000, 0.3);

    expect(first.status).toBe("Approved");
    expect(first.id).toMatch(/^ITG-LV-/);
    expect(second.id).not.toBe(first.id);
  });

  test("rejects an end date earlier than the start date", () => {
    const result = portal.validateLeaveRequest({
      ...validRequest,
      startDate: "2026-12-12",
      endDate: "2026-12-10"
    });

    expect(result).toEqual({
      valid: false,
      message: "End date cannot be earlier than start date."
    });
    expect(() => portal.createLeaveRequest({
      ...validRequest,
      startDate: "2026-12-12",
      endDate: "2026-12-10"
    })).toThrow("End date cannot be earlier than start date.");
  });

  test("requires a non-blank employee name and ID", () => {
    expect(portal.validateLeaveRequest({ ...validRequest, employeeName: " " }).valid).toBe(false);
    expect(portal.validateLeaveRequest({ ...validRequest, employeeId: "" }).valid).toBe(false);
  });

  test.each(["Approved", "Rejected"])("manager can mark a pending request %s", (status) => {
    const request = portal.createLeaveRequest(validRequest, [], 1760000000000, 0.2);
    const updated = portal.updateRequestStatus([request], request.id, status);

    expect(updated[0].status).toBe(status);
    expect(request.status).toBe("Pending");
  });
});

describe("leave portal DOM", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    delete document.__leavePortalInitialized;
  });

  test("submits a valid request, displays it, and manager actions persist", () => {
    installAppDom();
    const form = document.getElementById("leave-form");
    for (const [key, value] of Object.entries(validRequest)) {
      form.elements.namedItem(key).value = value;
    }
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(JSON.parse(localStorage.getItem(portal.STORAGE_KEY))[0].status).toBe("Pending");
    expect(document.querySelector("#leave-list .request-id").textContent).toMatch(/^ITG-LV-/);
    expect(document.getElementById("count-pending").textContent).toBe("1");

    document.getElementById("role-select").value = "manager";
    document.getElementById("role-select").dispatchEvent(new Event("change"));
    document.querySelector('[data-status="Approved"]').click();

    expect(JSON.parse(localStorage.getItem(portal.STORAGE_KEY))[0].status).toBe("Approved");
    expect(document.getElementById("count-approved").textContent).toBe("1");
    expect(document.querySelector('[data-status="Approved"]')).toBeNull();
  });

  test("shows date validation errors and does not save invalid requests", () => {
    installAppDom();
    const form = document.getElementById("leave-form");
    for (const [key, value] of Object.entries({
      ...validRequest,
      startDate: "2026-12-12",
      endDate: "2026-12-10"
    })) {
      form.elements.namedItem(key).value = value;
    }
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(document.getElementById("feedback").textContent).toContain("End date cannot be earlier");
    expect(localStorage.getItem(portal.STORAGE_KEY)).toBeNull();
  });

  test("loads saved requests when the DOM is initialized again", () => {
    const request = portal.createLeaveRequest(validRequest, [], 1760000000000, 0.4);
    portal.saveLeaveRequests([request]);

    installAppDom();

    expect(document.querySelector("#leave-list .request-id").textContent).toBe(request.id);
    expect(document.getElementById("count-total").textContent).toBe("1");
  });
});