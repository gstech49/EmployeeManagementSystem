import { Inngest } from "inngest";
import Attendance from "../models/Attendance.js";
import Employee from "../models/Employee.js";
import LeaveApplication from "../models/LeaveApplication.js";
import sendEmail from "../config/nodemailer.js";

// Create a client to send and receive events
export const inngest = new Inngest({ id: "fullstack-ems" });

const TIME_ZONE = "Asia/Karachi";

// Auto check-out for employees
const autoCheckOut = inngest.createFunction(
  { id: "auto-check-out", triggers: [{ event: "employee/check-out" }] },
  async ({ event, step }) => {
    const { employeeId, attendanceId } = event.data;

    // Wait for 9 hours
    await step.sleep("wait-for-the-9-hours", "9h");

    // Send a reminder email if the employee still hasn't checked out.
    // Wrapped in step.run so the email is sent only once (not on every replay).
    const reminderSent = await step.run("send-check-out-reminder", async () => {
      const attendance = await Attendance.findById(attendanceId).lean();
      if (!attendance || attendance.checkOut) return false;

      const employee = await Employee.findById(employeeId).lean();
      if (!employee) return false;

      await sendEmail({
        to: employee.email,
        subject: "Attendance Check-Out Reminder",
        body: `<div style="max-width: 600px;">
          <h2>Hi ${employee.firstName}, 👋</h2>
          <p style="font-size: 16px;">You have a check-in in ${employee.department} today:</p>
          <p style="font-size: 18px; font-weight: bold; color: #007bff; margin: 8px 0;">${new Date(attendance.checkIn).toLocaleTimeString("en-US", { timeZone: TIME_ZONE })}</p>
          <p style="font-size: 16px;">Please make sure to check-out in one hour.</p>
          <p style="font-size: 16px;">If you have any questions, please contact your admin.</p>
          <br />
          <p style="font-size: 16px;">Best Regards,</p>
          <p style="font-size: 16px;">EMS</p>
        </div>`,
      });

      return true;
    });

    if (!reminderSent) return { reminderSent: false };

    // Wait 1 more hour, then auto check-out as a half day with status "LATE"
    await step.sleep("wait-for-the-1-hour", "1h");

    await step.run("auto-check-out-attendance", async () => {
      const attendance = await Attendance.findById(attendanceId);
      if (!attendance || attendance.checkOut) return;

      attendance.checkOut = new Date(
        new Date(attendance.checkIn).getTime() + 4 * 60 * 60 * 1000
      );
      attendance.workingHours = 4;
      attendance.dayType = "Half Day";
      attendance.status = "LATE";
      await attendance.save();
    });

    return { reminderSent: true };
  }
);

// Email the admin if a leave application is still pending after 24 hours
const leaveApplicationReminder = inngest.createFunction(
  { id: "leave-application-reminder", triggers: [{ event: "leave/pending" }] },
  async ({ event, step }) => {
    const { leaveApplicationId } = event.data;

    // Wait for 24 hours
    await step.sleep("wait-for-the-24-hours", "24h");

    await step.run("send-leave-reminder", async () => {
      const leaveApplication = await LeaveApplication.findById(leaveApplicationId).lean();
      if (leaveApplication?.status !== "PENDING") return;

      const employee = await Employee.findById(leaveApplication.employeeId).lean();
      if (!employee) return;

      await sendEmail({
        to: process.env.ADMIN_EMAIL,
        subject: "Leave Application Reminder",
        body: `<div style="max-width: 600px;">
          <h2>Hi Admin, 👋</h2>
          <p style="font-size: 16px;">You have a leave application in ${employee.department} today:</p>
          <p style="font-size: 18px; font-weight: bold; color: #007bff; margin: 8px 0;">${new Date(leaveApplication.startDate).toLocaleDateString("en-US", { timeZone: TIME_ZONE })}</p>
          <p style="font-size: 16px;">Please make sure to take action on this leave application.</p>
          <br />
          <p style="font-size: 16px;">Best Regards,</p>
          <p style="font-size: 16px;">EMS</p>
        </div>`,
      });
    });
  }
);

// Cron: every day at 11:30 AM PKT, email employees who haven't marked attendance
const attendanceReminderCron = inngest.createFunction(
  {
    id: "attendance-reminder-cron",
    triggers: [{ cron: "TZ=Asia/Karachi 30 11 * * *" }],
  },
  async ({ step }) => {
    // Step 1: Today's date range in PKT (UTC+05:00), as UTC ISO strings
    const today = await step.run("get-todays-date-range", async () => {
      const dateStr = new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE }); // YYYY-MM-DD
      const startUTC = new Date(`${dateStr}T00:00:00+05:00`);
      const endUTC = new Date(startUTC.getTime() + 24 * 60 * 60 * 1000);
      return { startUTC: startUTC.toISOString(), endUTC: endUTC.toISOString() };
    });

    // Step 2: Get all active, non-deleted employees
    const activeEmployees = await step.run("get-active-employees", async () => {
      const employees = await Employee.find({
        isDeleted: false,
        employeeStatus: "ACTIVE",
      }).lean();

      return employees.map((employee) => ({
        _id: employee._id.toString(),
        firstName: employee.firstName,
        lastName: employee.lastName,
        email: employee.email,
        department: employee.department,
      }));
    });

    // Step 3: Employee IDs on approved leave today
    const onLeaveIds = await step.run("get-on-leave-ids", async () => {
      const leaves = await LeaveApplication.find({
        status: "APPROVED",
        startDate: { $lt: new Date(today.endUTC) },
        endDate: { $gte: new Date(today.startUTC) },
      }).lean();

      return leaves.map((leave) => leave.employeeId.toString());
    });

    // Step 4: Employee IDs who have checked in today
    const checkedInIds = await step.run("get-checked-in-ids", async () => {
      const attendances = await Attendance.find({
        checkIn: { $gte: new Date(today.startUTC), $lt: new Date(today.endUTC) },
      }).lean();

      return attendances.map((attendance) => attendance.employeeId.toString());
    });

    // Step 5: Absent = not on leave and not checked in
    const absentEmployees = activeEmployees.filter(
      (emp) => !onLeaveIds.includes(emp._id) && !checkedInIds.includes(emp._id)
    );

    // Step 6: Send reminder emails to absent employees
    let emailsSent = 0;
    if (absentEmployees.length > 0) {
      emailsSent = await step.run("send-reminder-emails", async () => {
        const results = await Promise.allSettled(
          absentEmployees.map((emp) =>
            sendEmail({
              to: emp.email,
              subject: "Absent Reminder, please mark your attendance",
              body: `<div style="max-width: 600px; font-family: Arial, sans-serif;">
                <h2>Hi ${emp.firstName}, 👋</h2>
                <p style="font-size: 16px;">We noticed you haven't marked your attendance yet today.</p>
                <p style="font-size: 16px;">The deadline was <strong>11:30 AM</strong> and your attendance is still missing.</p>
                <p style="font-size: 16px;">Please check in as soon as possible or contact your admin if you're facing any issues.</p>
                <br />
                <p style="font-size: 14px; color: #666;">Department: ${emp.department}</p>
                <br />
                <p style="font-size: 16px;">Best Regards,</p>
                <p style="font-size: 16px;"><strong>QuickEMS</strong></p>
              </div>`,
            })
          )
        );

        results.forEach((result, i) => {
          if (result.status === "rejected") {
            console.error(`Failed to email ${absentEmployees[i].email}:`, result.reason);
          }
        });

        return results.filter((r) => r.status === "fulfilled").length;
      });
    }

    await Promise.all(emailPromises);
    return {
      totalActive: activeEmployees.length,
      onLeave: onLeaveIds.length,
      checkedIn: checkedInIds.length,
      absent: absentEmployees.length,
      emailsSent,
    };
  }
);

// Export all Inngest functions
export const functions = [
  autoCheckOut,
  leaveApplicationReminder,
  attendanceReminderCron,
];