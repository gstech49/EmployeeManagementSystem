import { inngest } from "../inngest/index.js";
import Attendance from "../models/Attendance.js";
import Employee from "../models/Employee.js";

// ---- NEW: Karachi timezone helpers ----
const KARACHI = 'Asia/Karachi';

// Returns midnight (00:00) of the current Karachi day as a Date
const getDayStart = (d = new Date()) => {
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: KARACHI }).format(d); // YYYY-MM-DD
    return new Date(`${ymd}T00:00:00+05:00`);
};

// Returns the hour (0-23) and minute in Karachi time
const getHourMinute = (d = new Date()) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: KARACHI, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(d);
    return {
        h: +parts.find(p => p.type === 'hour').value,
        m: +parts.find(p => p.type === 'minute').value,
    };
};
// ---- end of new helpers ----

// Clock in/out for employee
//POST /api/attendance
export const clockInOut = async (req, res) => {
    try {
        const session = req.session;
        const employee = await Employee.findOne({ userId: session.userId });
        if(!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }
        if(employee.isDeleted) {
            return res.status(403).json({ error: 'Your account is deactivated. You cannot clock in or out.' });
        }

        const today = getDayStart(); // CHANGED: start of today in Karachi time
        const existingRecord = await Attendance.findOne({
             employeeId: employee._id, 
             date: today
        });
        const now = new Date();
        if (!existingRecord) {
            // No attendance record for today, create one and clock in
            const { h, m } = getHourMinute(now); // NEW: hour and minute in Karachi time
            const isLate = h > 9 || (h === 9 && m > 0); // CHANGED: late after 9:00 AM
            const newAttendance = await Attendance.create({
                employeeId: employee._id,
                date: today,
                checkIn: now,
                status: isLate ? 'LATE' : 'PRESENT'
            });
            await inngest.send({
                name: "employee/check-out",
                data: {
                    employeeId: employee._id,
                    attendanceId: newAttendance._id
                }
            });
            return res.json({ success: true, type: 'CLOCK_IN', data: newAttendance, message: 'Clocked in successfully' });
        }else if (!existingRecord.checkOut) {
           const checkInTime = new Date(existingRecord.checkIn).getTime()
              const diffMs = now.getTime() - checkInTime;
              const diffHrs = diffMs / (1000 * 60 * 60);
              existingRecord.checkOut = now;
              //Compute working hours and day type
              const workingHours = parseFloat(diffHrs.toFixed(2));
              let dayType = "Half Day";
              if (workingHours >= 8) {
                  dayType = "Full Day";
              }else if (workingHours >= 6) {
                  dayType = "Three Quarter Day";
              }else if (workingHours >= 4) {
                  dayType = "Half Day";
              }else dayType = "Short Day";
                existingRecord.workingHours = workingHours;
                existingRecord.dayType = dayType;
                await existingRecord.save();
                return res.json({ success: true, type: 'CLOCK_OUT', data: existingRecord, message: 'Clocked out successfully' });
        }else {
            return res.status(400).json({ error: 'You have already clocked out for today' });
        }
        
    } catch (error) {
        console.error('Attendance Error:', error);
        return res.status(500).json({ error: 'Operation Failed' });
    }
};

//Get attendance for employee
//GET /api/attendance
export const getAttendance = async (req, res) => {
    try {
        const session = req.session;
        const employee = await Employee.findOne({ userId: session.userId });
        if(!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }
        const limit = parseInt(req.query.limit || 30); // Default limit is 30 if not provided
        const history = await Attendance.find({ employeeId: employee._id })
            .sort({ date: -1 })
            .limit(limit);
        return res.json({data: history, employee: {isDeleted: employee.isDeleted}});
    }
     
    catch (error) {
        console.error('Attendance Error:', error);
        return res.status(500).json({ error: 'Failed to fetch attendance records' });
    }
};