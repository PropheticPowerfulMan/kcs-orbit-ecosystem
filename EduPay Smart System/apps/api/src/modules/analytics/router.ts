import { Router } from "express";
import { authGuard, authorize, AuthenticatedRequest } from "../../middlewares/auth";
import { getSchoolFinanceOverview } from "../finance/service";
export const analyticsRouter = Router();
analyticsRouter.use(authGuard);
analyticsRouter.get("/overview", authorize("ADMIN", "ACCOUNTANT"), async (req: AuthenticatedRequest, res) => {
 try {
  // The legacy dashboard must use the same allocated family ledger as finance.
  // A multi-child payment is counted once, rather than deducted in full per child.
  const overview = await getSchoolFinanceOverview({ schoolId: req.user!.schoolId });
  return res.json({ totalRevenue: overview.totalRevenue, monthlyRevenue: overview.monthlyRevenue, paymentSuccessRate: overview.paymentSuccessRate, outstandingDebt: overview.outstandingDebt });
 } catch {
  return res.status(503).json({ code: "FINANCIAL_DATA_UNAVAILABLE", message: "Chiffres financiers momentanément indisponibles. Réessayez. / Financial figures are temporarily unavailable. Please retry." });
 }
});
