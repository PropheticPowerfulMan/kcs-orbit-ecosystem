import { Router } from "express";
import { z } from "zod";
import { orbitRegistryIsEnabled, readOrbitRegistryMirror } from "../../integrations/orbitRegistry";
import { prisma } from "../../prisma";
import { authGuard, authorize, AuthenticatedRequest } from "../../middlewares/auth";

const classSchema = z.object({
  name: z.string().min(2),
  level: z.string().min(1)
});


export const classRouter = Router();
classRouter.use(authGuard);

classRouter.post("/", authorize("ADMIN", "ACCOUNTANT"), async (req: AuthenticatedRequest, res) => {
  if (orbitRegistryIsEnabled()) {
    return res.status(409).json({
      message: "La creation locale de classes est desactivee dans EduPay quand le registre Orbit est actif. Creez d'abord la classe dans SAVANEX."
    });
  }

  const payload = classSchema.parse(req.body);
  try {
    const result = await prisma.class.create({
      data: {
        ...payload,
        schoolId: req.user!.schoolId
      }
    });
    res.status(201).json(result);
  } catch (error) {
    console.error("Class creation was not confirmed");
    res.status(503).json({code:"CLASS_SAVE_UNAVAILABLE",message:"Création non confirmée. Actualisez avant de réessayer. / Creation not confirmed. Refresh before retrying."});
  }
});

classRouter.get("/", authorize("ADMIN", "ACCOUNTANT", "PARENT"), async (req: AuthenticatedRequest, res) => {
  if (orbitRegistryIsEnabled()) {
    try {
      const mirrored = await readOrbitRegistryMirror(req.user!.schoolId);
      return res.json(mirrored.classes);
    } catch (error) {
      console.error("Orbit unavailable on class list", error);
      return res.status(503).json({code:"CLASS_REGISTRY_UNAVAILABLE",message:"Registre des classes indisponible. / Class registry unavailable."});
    }
  }

  try {
    const rows = await prisma.class.findMany({ where: { schoolId: req.user!.schoolId } });
    if (rows.length === 0) return res.json([]);
    return res.json(rows);
  } catch (error) {
    console.error("Class register temporarily unavailable");
    return res.status(503).json({code:"CLASS_REGISTRY_UNAVAILABLE",message:"Registre des classes indisponible. / Class registry unavailable."});
  }
});
