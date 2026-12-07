import { useCallback, useEffect, useState } from "react"
import {dummyEmployeeData, dummyPayslipData} from "../assets/assets"
import {Loader} from "lucide-react"
import PayslipList from "../components/payslip/PayslipList"
import GeneratePayslipForm from "../components/payslip/GeneratePayslipForm"
import { useAuth } from "../context/AuthContext"
import toast from "react-hot-toast"
import api from "../api/axios"

const Payslip = () => {
  const [payslip, setPayslip] = useState([])
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  const fetchPayslip = useCallback(async()=>{
    try{
      const response = await api.get("/payslips")
      setPayslip(response.data.data || [])
    }catch(error){
      toast.error(error?.response?.data?.error || error?.message)
    }finally{
      setLoading(false)
    }
  },[])

  useEffect(()=>{
    fetchPayslip()
  },[fetchPayslip])

  useEffect(()=>{
    // if(isAdmin) setEmployees(dummyEmployeeData)
    if(isAdmin)
       api.get("/employees").then((response) => setEmployees(response.data.filter((emp) => 
      !emp.isDeleted))).catch((error) => {})
    }
  ,[isAdmin])

  if(loading) return <Loader/>

  return (
    <div className="animate-fade-in">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="page-title">Payslips</h1>
          <p className="page-subtitle">{isAdmin ? "Generate and manage employee payslips" : "Your payslip history"}</p>
        </div>
        {isAdmin && <GeneratePayslipForm employees={employees} onSuccess={fetchPayslip}/>}
      </div>
      <PayslipList payslip={payslip} isAdmin={isAdmin}/>
    </div>
  )
}

export default Payslip