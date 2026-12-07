(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LeavePortalManager = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function decide(request, status, feedback, managerId, timestamp) {
    if (!request || request.status !== "Pending") throw new Error("This leave request is no longer pending.");
    if (!["Approved", "Rejected"].includes(status)) throw new Error("Choose approve or reject.");
    const note = typeof feedback === "string" ? feedback.trim() : "";
    if (!note) throw new Error("Manager feedback is required for every decision.");
    if (typeof managerId !== "string" || !managerId.trim()) throw new Error("Manager ID is required.");
    request.status = status;
    request.managerFeedback = note;
    request.decidedBy = managerId.trim();
    request.decidedAt = timestamp || new Date().toISOString();
    if (status === "Rejected") {
      request.rejectionReason = note;
      request.rejectedBy = managerId.trim();
      request.rejectedAt = request.decidedAt;
    }
    return request;
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  }

  function managerDataCsv(data) {
    const headers = [
      "Record Type", "Employee ID", "Employee Name", "Email", "Department", "Designation", "Location",
      "Role", "Leave Type", "Entitlement", "Used", "Available", "Request ID", "Start Date", "End Date",
      "Days", "Employee Reason", "Status", "Manager Feedback", "Manager ID", "Decision Timestamp",
      "Rejection Reason", "Holiday Year", "Holiday Name", "Holiday Date", "Holiday Description",
      "Applicable", "Source / HR Approval", "Sample Data"
    ];
    const employees = new Map(data.employees.map(employee => [employee.employeeId, employee]));
    const records = [];
    data.employees.forEach(employee => records.push({ type: "Employee", employee }));
    data.balances.forEach(balance => {
      Object.entries(balance.leaveTypes).forEach(([leaveType, leave]) => {
        records.push({
          type: "Balance",
          employee: employees.get(balance.employeeId),
          leaveType,
          entitlement: leave.entitlement,
          used: leave.used,
          available: Math.max(0, leave.entitlement - leave.used),
          year: balance.leaveYear
        });
      });
    });
    data.requests.forEach(request => records.push({
      type: "Leave request",
      employee: employees.get(request.employeeId),
      request
    }));
    data.holidays.forEach(holiday => records.push({ type: "Restricted holiday", holiday }));

    const rows = records.map(record => {
      const employee = record.employee || {};
      const request = record.request || {};
      const balance = record.type === "Balance" ? record : {};
      const holiday = record.holiday || {};
      return [
        record.type,
        employee.employeeId,
        employee.employeeName,
        employee.email,
        employee.department,
        employee.designation,
        employee.location,
        employee.role,
        request.leaveType || balance.leaveType,
        balance.entitlement,
        balance.used,
        balance.available,
        request.requestId,
        request.startDate,
        request.endDate,
        request.totalDays,
        request.reason,
        request.status,
        request.managerFeedback || (request.status === "Rejected" ? request.rejectionReason : ""),
        request.decidedBy || request.rejectedBy,
        request.decidedAt || request.rejectedAt,
        request.rejectionReason,
        holiday.year || balance.year,
        holiday.holidayName,
        holiday.holidayDate,
        holiday.holidayDescription,
        holiday.applicable,
        holiday.sourceApproval,
        holiday.isSample
      ].map(csvCell).join(",");
    });
    return `\uFEFF${[headers.map(csvCell).join(","), ...rows].join("\r\n")}`;
  }

  return { decide, managerDataCsv };
}));
