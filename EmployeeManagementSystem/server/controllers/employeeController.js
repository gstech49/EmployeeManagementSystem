
import Employee from "../models/Employee.js";
import bcrypt from "bcrypt";
import User from "../models/User.js";
//Get Employees

//GET /api/employees
export const getEmployees = async (req, res) => {
     console.log("getEmployees hit, query:", req.query);
    try {
        const { department } = req.query;
        const where = {  };
        if (department) {
            where.department = department;
        }

        const employees = await Employee.find(where)
            .sort({ createdAt: -1 })
            .populate("userId", "email role")
            .lean();

        const result = employees.map((emp) => ({
            ...emp,
            id: emp._id.toString(),
            user: emp.userId
                ? { email: emp.userId.email, role: emp.userId.role }
                : null,
        }));
        return res.json(result);
    } catch (error) {
        console.error("Error fetching employees:", error);
        return res.status(500).json({ error: "Failed to fetch employees" });
    }
};

//GET /api/employees/:id
export const getEmployeeById = async (req, res) => {
    try {
        const { id } = req.params;
        const employee = await Employee.findById(id)
            .populate('userId', 'email role')
            .lean();
        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }
        return res.json({
            ...employee,
            id: employee._id.toString(),
            user: employee.userId
                ? { email: employee.userId.email, role: employee.userId.role }
                : null
        });
    } catch (error) {
        return res.status(500).json({ error: 'Failed to fetch employee' });
    }
};

//Create Employee

//POST /api/employees
export const createEmployee = async (req, res) => {
    console.log("createEmployee hit, body:", req.body);
    try {
        const {firstName, lastName, email, phone, position, department, basicSalary, allowances, deductions, joinDate, password, role, bio} = req.body;
        if (!firstName || !lastName || !email || !password ) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        const hashed = await bcrypt.hash(password, 10);
        const user = await User.create({ 
            email, 
            password: hashed, 
            role: role || 'EMPLOYEE' 
        });
        const employee = await Employee.create({
            userId: user._id,
            firstName,
            lastName,
            email,
            phone,
            position,
            department: department || 'Engineering',
            basicSalary: Number(basicSalary) || 0,
            allowances: Number(allowances) || 0,
            deductions: Number(deductions) || 0,
            joinDate: new Date(joinDate),
            bio: bio || ''
        });
        return res.status(201).json({success: true, employee});
    } catch (error) {
        if(error.code === 11000) {
            return res.status(400).json({ error: 'Email already exists' });
        }
        console.error("Create Employee Error:", error);
        return res.status(500).json({ error: 'Failed to create employee' });
    }
};

//Update Employee

//PUT /api/employees/:id
export const updateEmployee = async (req, res) => {
     try {
        const {id} = req.params;
        const {firstName, lastName, email, phone, position, department, basicSalary, allowances, deductions,
             password, role, bio, employmentStatus} = req.body;
        console.log("updateEmployee hit, id:", id, "body:", req.body);
        const employee = await Employee.findById(id);
        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }
         await Employee.findByIdAndUpdate(id, {
            firstName,
            lastName,
            email,
            phone,
            position,
            department: department || 'Engineering',
            basicSalary: Number(basicSalary) || 0,
            allowances: Number(allowances) || 0,
            deductions: Number(deductions) || 0,
            employmentStatus: employmentStatus || "ACTIVE",
            bio: bio || ''
        });
        // Update user record
        const userUpdate = {email};
        if(role) userUpdate.role = role;
        if(password) userUpdate.password = await bcrypt.hash(password, 10);
        await User.findByIdAndUpdate(employee.userId, userUpdate);

        return res.json({success: true});
    } catch (error) {
        if(error.code === 11000) {
            return res.status(400).json({ error: 'Email already exists' });
        }
        return res.status(500).json({ error: 'Failed to update employee' });
    }
};

//Delete Employee

//DELETE /api/employees/:id
export const deleteEmployee = async (req, res) => {
    try {
        const {id} = req.params;
        const employee = await Employee.findById(id);
        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }
        employee.isDeleted = true;
        employee.employmentStatus = 'INACTIVE';
        await employee.save();
        return res.json({success: true});
    } catch (error) {
        res.status(500).json({ error: "Failed to delete employee" });
    }
};
