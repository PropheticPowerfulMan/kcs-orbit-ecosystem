import { Router } from "express";
import ExcelJS from "exceljs";
import {createFinancialDocument,finishFinancialDocument} from "../../utils/financialDocuments";
import { prisma } from "../../prisma";
import { authGuard, authorize, AuthenticatedRequest } from "../../middlewares/auth";

export const exportRouter = Router();
exportRouter.use(authGuard);

exportRouter.get("/payments.xlsx", authorize("ADMIN", "ACCOUNTANT"), async (req: AuthenticatedRequest, res) => {
  const payments = await prisma.payment.findMany({
    where: { schoolId: req.user!.schoolId },
    include: { parent: true }
  });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Payments");
  sheet.columns = [
    { header: "Transaction", key: "tx", width: 28 },
    { header: "Parent", key: "parent", width: 28 },
    { header: "Amount", key: "amount", width: 14 },
    { header: "Status", key: "status", width: 16 },
    { header: "Method", key: "method", width: 18 }
  ];

  payments.forEach((p) => {
    sheet.addRow({
      tx: p.transactionNumber,
      parent: p.parent.fullName,
      amount: p.amount,
      status: p.status,
      method: p.method
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", "attachment; filename=payments.xlsx");
  res.send(Buffer.from(buffer));
});

exportRouter.get("/report.pdf", authorize("ADMIN", "ACCOUNTANT"), async (req: AuthenticatedRequest, res) => {
  const revenue = await prisma.payment.aggregate({
    where: { schoolId: req.user!.schoolId, status: "COMPLETED" },
    _sum: { amount: true }
  });

  const doc = createFinancialDocument("Financial summary");
  const chunks: Buffer[] = [];
  doc.on("data", (d: Buffer) => chunks.push(d));
  doc.on("end", () => {
    const buffer = Buffer.concat(chunks);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "attachment; filename=financial-report.pdf");
    res.send(buffer);
  });

  doc.font('Helvetica').fontSize(8).fillColor('#927b49').text('FINANCIAL SUMMARY');
  doc.moveDown(.7);doc.font('Times-Bold').fontSize(27).fillColor('#203c49').text('Financial report');
  doc.moveDown(.7);doc.font('Helvetica').fontSize(10).fillColor('#627a7c').text('Completed payment revenue recorded in EduPay.');
  doc.moveDown(2);doc.font('Helvetica-Bold').fontSize(10).fillColor('#203c49').text('TOTAL COMPLETED REVENUE');
  doc.moveDown(.6);doc.fontSize(30).fillColor('#295a4f').text('$ '+Number(revenue._sum.amount || 0).toFixed(2)+' USD');
  doc.moveDown(1);doc.font('Helvetica').fontSize(9).fillColor('#627a7c').text('Generated: '+new Date().toISOString());
  finishFinancialDocument(doc,'Financial summary','KCS / EduPay');
});
