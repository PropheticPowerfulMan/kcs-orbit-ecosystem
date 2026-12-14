import {archiveRegistryIdentity,restoreRegistryIdentity} from '../services/registry-archive';
import {revokeDeletedRegistryAccess,type DeletedRegistryIdentity} from '../services/registry-deletion';
import { AppSlug, Prisma } from "@prisma/client";
import { buildCanonicalExternalId, RegistryEntityTypeSchema } from "@ecosystem/shared-contracts";
import { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db";
import {
  buildStudentClassUpdate,
  normalizeClassKey,
  type OrbitClassReference,
} from "../services/student-class-assignment";

const entityTypeSchema = RegistryEntityTypeSchema;

const canonicalNameShape = {
  fullName: z.string().min(1).optional(),
  firstName: z.string().min(1).optional(),
  middleName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
};

const familyContactSchema = z.object({
  kind: z.enum(["MOTHER", "RELATIVE", "HOUSEHOLD_AGENT"]),
  firstName: z.string().trim().min(1),
  middleName: z.string().trim().optional(),
  lastName: z.string().trim().min(1),
  relationship: z.string().trim().min(1),
  role: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(6).optional(),
  physicalAddress: z.string().trim().optional(),
  authorizedPickup: z.boolean().default(false),
  emergencyContact: z.boolean().default(false),
}).refine((contact) => Boolean(contact.email || contact.phone), {
  message: "A family contact requires an email address or phone number",
});

function withCanonicalNameValidation<T extends z.ZodRawShape>(shape: T) {
  return z.object({
    ...canonicalNameShape,
    ...shape,
  }).superRefine((value, ctx) => {
  if (value.fullName || (value.firstName && value.lastName)) {
    return;
  }

  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: "fullName or firstName and lastName are required",
  });
  });
}

const createParentSchema = withCanonicalNameValidation({
  organizationId: z.string().min(1),
  accessCode: z.string().min(6).max(24).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(6).optional(),
  physicalAddress: z.string().min(1).optional(),
  mustChangePassword: z.boolean().optional(),
  additionalEmails: z.array(z.string().trim().email()).max(3).optional(),
  familyContacts: z.array(familyContactSchema).max(20).optional(),
});

const createTeacherSchema = withCanonicalNameValidation({
  organizationId: z.string().min(1),
  accessCode: z.string().min(6).max(24).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(6).optional(),
  physicalAddress: z.string().min(1).optional(),
  subject: z.string().min(1).optional(),
});

const createStudentSchema = z.object({
  organizationId: z.string().min(1),
  firstName: z.string().min(1),
  middleName: z.string().min(1).optional(),
  lastName: z.string().min(1),
  gender: z.string().min(1),
  accessCode: z.string().min(6).max(24).optional(),
  studentNumber: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(6).optional(),
  dateOfBirth: z.coerce.date().optional(),
  status: z.string().min(1).optional(),
  mustChangePassword: z.boolean().optional(),
  className: z.string().min(1).optional(),
  parentOrbitId: z.string().optional(),
  classOrbitId: z.string().optional(),
});

const createFamilySchema = z.object({
  organizationId: z.string().min(1),
  parent: withCanonicalNameValidation({
    accessCode: z.string().min(6).max(24).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(6).optional(),
    physicalAddress: z.string().min(1).optional(),
    mustChangePassword: z.boolean().optional(),
    additionalEmails: z.array(z.string().trim().email()).max(3).optional(),
  familyContacts: z.array(familyContactSchema).max(20).optional(),
  }),
  students: z.array(createStudentSchema.omit({ organizationId: true, parentOrbitId: true })).min(1),
});

const deleteQuerySchema = z.object({
  organizationId: z.string().min(1),
  identifierType: z.enum(["orbitId", "externalId"]).default("orbitId"),
});

const updateParentSchema = z.object({
  fullName: z.string().min(1).optional(),
  firstName: z.string().min(1).nullable().optional(),
  middleName: z.string().min(1).nullable().optional(),
  lastName: z.string().min(1).nullable().optional(),
  accessCode: z.string().min(6).max(24).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(6).nullable().optional(),
  physicalAddress: z.string().min(1).nullable().optional(),
  mustChangePassword: z.boolean().optional(),
  photoData: z.string().nullable().optional(),
  photoSource: z.string().nullable().optional(),
  studentIds: z.array(z.string().min(1)).max(100).optional(),
  additionalEmails: z.array(z.string().trim().email()).max(3).optional(),
  familyContacts: z.array(familyContactSchema).max(20).optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: "At least one field must be provided",
});

const updateTeacherSchema = z.object({
  fullName: z.string().min(1).optional(),
  firstName: z.string().min(1).nullable().optional(),
  middleName: z.string().min(1).nullable().optional(),
  lastName: z.string().min(1).nullable().optional(),
  accessCode: z.string().min(6).max(24).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(6).nullable().optional(),
  physicalAddress: z.string().min(1).nullable().optional(),
  subject: z.string().min(1).nullable().optional(),
  employeeType: z.string().min(1).nullable().optional(),
  department: z.string().min(1).nullable().optional(),
  jobTitle: z.string().min(1).nullable().optional(),
  mustChangePassword: z.boolean().optional(),
  photoData: z.string().nullable().optional(),
  photoSource: z.string().nullable().optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: "At least one field must be provided",
});

const updateStudentSchema = z.object({
  firstName: z.string().min(1).optional(),
  middleName: z.string().min(1).nullable().optional(),
  lastName: z.string().min(1).optional(),
  gender: z.string().min(1).optional(),
  accessCode: z.string().min(6).max(24).nullable().optional(),
  studentNumber: z.string().min(1).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(6).nullable().optional(),
  dateOfBirth: z.coerce.date().nullable().optional(),
  status: z.string().min(1).optional(),
  mustChangePassword: z.boolean().optional(),
  className: z.string().min(1).nullable().optional(),
  parentOrbitId: z.string().nullable().optional(),
  classOrbitId: z.string().nullable().optional(),
  photoData: z.string().nullable().optional(),
  photoSource: z.string().nullable().optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: "At least one field must be provided",
});

function getAppSlug(req: Request) {
  return req.integration?.appSlug;
}

function normalizeText(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function buildCanonicalFullName(input: { fullName?: string | null; firstName?: string | null; middleName?: string | null; lastName?: string | null }) {
  const structured = [input.lastName, input.middleName, input.firstName]
    .filter(Boolean)
    .join(" ");
  return normalizeText(structured || input.fullName || "");
}

function buildGeneratedExternalId(appSlug: AppSlug, entityType: z.infer<typeof entityTypeSchema>) {
  return buildCanonicalExternalId({ appSlug, entityType });
}

type RegistryDbClient = Prisma.TransactionClient | typeof prisma;
type AccessCodeEntityType = Exclude<z.infer<typeof entityTypeSchema>, "family">;

const accessCodePrefixByEntityType: Record<AccessCodeEntityType, string> = {
  parent: "PAR",
  student: "STU",
  teacher: "TCH",
};

function normalizeAccessCode(value: string) {
  return normalizeText(value).toUpperCase();
}

function isTeachingEmployeeType(value?: string | null) {
  const normalized = normalizeText(value || "").toLowerCase().replace(/[ _-]+/g, " ");
  return ["teacher", "teaching", "enseignant", "enseignante", "professeur", "academic teacher"].includes(normalized);
}

function generateAccessCode(entityType: AccessCodeEntityType) {
  return `ACC-${accessCodePrefixByEntityType[entityType]}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

async function findAccessCodeConflict(db: RegistryDbClient, accessCode: string) {
  const normalizedAccessCode = normalizeAccessCode(accessCode);
  const [parent, student, teacher] = await Promise.all([
    db.parent.findFirst({ where: { accessCode: normalizedAccessCode }, select: { id: true } }),
    db.student.findFirst({ where: { accessCode: normalizedAccessCode }, select: { id: true } }),
    db.teacher.findFirst({ where: { accessCode: normalizedAccessCode }, select: { id: true } }),
  ]);

  if (parent) {
    return { entityType: "parent" as const, id: parent.id };
  }

  if (student) {
    return { entityType: "student" as const, id: student.id };
  }

  if (teacher) {
    return { entityType: "teacher" as const, id: teacher.id };
  }

  return null;
}

async function ensureAccessCode(db: RegistryDbClient, entityType: AccessCodeEntityType, requestedAccessCode?: string | null, currentEntityId?: string) {
  const normalizedRequested = requestedAccessCode ? normalizeAccessCode(requestedAccessCode) : "";

  if (normalizedRequested) {
    const conflict = await findAccessCodeConflict(db, normalizedRequested);
    if (conflict && (conflict.entityType !== entityType || conflict.id !== currentEntityId)) {
      throw new Error(`Access code already exists: ${normalizedRequested}`);
    }

    return normalizedRequested;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const generated = generateAccessCode(entityType);
    const conflict = await findAccessCodeConflict(db, generated);
    if (!conflict) {
      return generated;
    }
  }

  return `ACC-${accessCodePrefixByEntityType[entityType]}-${Date.now().toString(36).toUpperCase()}`;
}

async function ensureOrganizationExists(organizationId: string) {
  return prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
}

async function createExternalLink(db: Prisma.TransactionClient, params: {
  organizationId: string;
  appSlug: AppSlug;
  entityType: string;
  nexusEntityId: string;
  externalId: string;
}) {
  return db.externalLink.create({
    data: params,
  });
}

async function createAuditLog(db: Prisma.TransactionClient, params: {
  organizationId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}) {
  const record = await db.auditLog.create({
    data: {
      organizationId: params.organizationId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      ...(params.metadata !== undefined ? { metadata: params.metadata as never } : {}),
    },
  });
  if(params.action.endsWith('.updated'))await db.auditLog.create({data:{organizationId:params.organizationId,action:'REGISTRY_DIRECT_EDIT',entityType:params.entityType,entityId:params.entityId,metadata:{sourceAction:params.action}}});
  return record;
}

async function createSyncEvent(db: Prisma.TransactionClient, params: {
  organizationId: string;
  appSlug: AppSlug;
  eventType: string;
  entityType: string;
  entityId: string;
  payload: unknown;
}) {
  return db.syncEvent.create({
    data: {
      organizationId: params.organizationId,
      appSlug: params.appSlug,
      eventType: params.eventType,
      entityType: params.entityType,
      entityId: params.entityId,
      direction: "INBOUND",
      status: "PROCESSED",
      payload: params.payload as never,
      processedAt: new Date(),
    },
  });
}

async function findDuplicateParent(organizationId: string, input: z.infer<typeof createParentSchema>) {
  const fullName = buildCanonicalFullName(input);
  const strongIdentifiers: Prisma.ParentWhereInput[] = [
    ...(input.email ? [{ email: { equals: input.email, mode: "insensitive" as const } }] : []),
    ...(input.phone ? [{ phone: input.phone }] : []),
  ];

  return prisma.parent.findFirst({
    where: {
      organizationId,
      OR: strongIdentifiers.length
        ? strongIdentifiers
        : [{ fullName: { equals: fullName, mode: "insensitive" as const } }],
    },
  });
}

async function findDuplicateTeacher(organizationId: string, input: z.infer<typeof createTeacherSchema>) {
  const fullName = buildCanonicalFullName(input);

  return prisma.teacher.findFirst({
    where: {
      organizationId,
      OR: [
        ...(input.email ? [{ email: { equals: input.email, mode: "insensitive" as const } }] : []),
        ...(input.phone ? [{ phone: input.phone }] : []),
        { fullName: { equals: fullName, mode: "insensitive" as const } },
      ],
    },
  });
}

async function findDuplicateStudent(organizationId: string, input: z.infer<typeof createStudentSchema>) {
  const duplicateFilters: Prisma.StudentWhereInput[] = [];

  if (input.studentNumber) {
    duplicateFilters.push({ studentNumber: { equals: input.studentNumber, mode: "insensitive" } });
  }

  if (input.email) {
    duplicateFilters.push({ email: { equals: input.email, mode: "insensitive" } });
  }

  if (!duplicateFilters.length) {
    duplicateFilters.push({
      firstName: { equals: normalizeText(input.firstName), mode: "insensitive" },
      lastName: { equals: normalizeText(input.lastName), mode: "insensitive" },
      gender: { equals: input.gender, mode: "insensitive" },
      ...(input.parentOrbitId ? { parentId: input.parentOrbitId } : {}),
      ...(input.classOrbitId ? { classId: input.classOrbitId } : {}),
    });
  }

  return prisma.student.findFirst({
    where: {
      organizationId,
      OR: duplicateFilters,
    },
  });
}

async function resolveEntityByIdentifier(params: {
  organizationId: string;
  appSlug: AppSlug;
  entityType: z.infer<typeof entityTypeSchema>;
  identifier: string;
  identifierType: "orbitId" | "externalId";
}) {
  if (params.identifierType === "orbitId") {
    const entity = await findEntityByOrbitId(params.organizationId, params.entityType, params.identifier);
    if (!entity) {
      return null;
    }

    return { orbitId: params.identifier, externalLinkId: null };
  }

  const link = await prisma.externalLink.findUnique({
    where: {
      organizationId_appSlug_entityType_externalId: {
        organizationId: params.organizationId,
        appSlug: params.appSlug,
        entityType: params.entityType,
        externalId: params.identifier,
      },
    },
  });

  if (!link) {
    return null;
  }

  return { orbitId: link.nexusEntityId, externalLinkId: link.id };
}

async function findEntityByOrbitId(organizationId: string, entityType: z.infer<typeof entityTypeSchema>, orbitId: string) {
  switch (entityType) {
    case "family":
      return prisma.parent.findFirst({ where: { id: orbitId, organizationId }, select: { id: true } });
    case "parent":
      return prisma.parent.findFirst({ where: { id: orbitId, organizationId }, select: { id: true } });
    case "student":
      return prisma.student.findFirst({ where: { id: orbitId, organizationId }, select: { id: true } });
    case "teacher":
      return prisma.teacher.findFirst({ where: { id: orbitId, organizationId }, select: { id: true } });
  }
}

async function deleteEntity(db:Prisma.TransactionClient,entityType:z.infer<typeof entityTypeSchema>,orbitId:string,organizationId:string,actor:string){
 const removed:DeletedRegistryIdentity[]=[];
 if(entityType==='family'){
  const children=await db.student.findMany({where:{parentId:orbitId},select:{id:true}});
  for(const child of children)removed.push(await revokeDeletedRegistryAccess(db,organizationId,'student',child.id,actor));
  // Academic and financial records remain attached to an archived identity.
  if(children.length)await db.student.updateMany({where:{id:{in:children.map(child=>child.id)}},data:{status:'ARCHIVED',parentId:null}});
 }
 if(entityType==='parent'||entityType==='family'){
  removed.push(await revokeDeletedRegistryAccess(db,organizationId,'parent',orbitId,actor));
  await db.student.updateMany({where:{parentId:orbitId},data:{parentId:null}});
  await db.externalLink.deleteMany({where:{organizationId,nexusEntityId:orbitId,entityType:{in:['parent','family']}}});
  await db.parent.delete({where:{id:orbitId}});
 }else if(entityType==='student'){
  removed.push(await revokeDeletedRegistryAccess(db,organizationId,'student',orbitId,actor));
  await db.student.update({where:{id:orbitId},data:{status:'ARCHIVED'}});
 }else{
  removed.push(await revokeDeletedRegistryAccess(db,organizationId,'teacher',orbitId,actor));
  await db.class.updateMany({where:{teacherId:orbitId},data:{teacherId:null}});
  await db.externalLink.deleteMany({where:{organizationId,nexusEntityId:orbitId,entityType:'teacher'}});
  await db.teacher.delete({where:{id:orbitId}});
 }
 return removed;
}

export async function updateRegistryEntity(req: Request, res: Response) {
  const appSlug = getAppSlug(req);
  if (!appSlug) {
    return res.status(401).json({ message: "Unauthorized integration request" });
  }

  const entityType = entityTypeSchema.parse(req.params.entityType);
  const query = deleteQuerySchema.parse(req.query);
  const payload = entityType === "parent"
    ? updateParentSchema.parse(req.body)
    : entityType === "teacher"
      ? updateTeacherSchema.parse(req.body)
    : entityType === "student"
      ? updateStudentSchema.parse(req.body)
      : null;

  if (!payload) {
    return res.status(400).json({ message: "Only parent, teacher and student updates are supported through this endpoint" });
  }

  const target = await resolveEntityByIdentifier({
    organizationId: query.organizationId,
    appSlug,
    entityType,
    identifier: String(req.params.identifier),
    identifierType: query.identifierType,
  });

  if (!target) {
    return res.status(404).json({ message: "Entity not found for this application" });
  }

  if (entityType === "parent") {
    const parentPayload = payload as z.infer<typeof updateParentSchema>;
    const normalizedAccessCode = parentPayload.accessCode ? normalizeAccessCode(parentPayload.accessCode) : null;
    if (normalizedAccessCode) {
      const conflict = await findAccessCodeConflict(prisma, normalizedAccessCode);
      if (conflict && (conflict.entityType !== "parent" || conflict.id !== target.orbitId)) {
        return res.status(409).json({ message: `Access code already exists: ${normalizedAccessCode}` });
      }
    }
    const duplicateFilters: Prisma.ParentWhereInput[] = [];
    if (parentPayload.email) {
      duplicateFilters.push({ email: { equals: parentPayload.email, mode: "insensitive" } });
    }
    if (parentPayload.phone) {
      duplicateFilters.push({ phone: parentPayload.phone });
    }

    if (duplicateFilters.length > 0) {
      const duplicate = await prisma.parent.findFirst({
        where: {
          organizationId: query.organizationId,
          id: { not: target.orbitId },
          OR: duplicateFilters,
        },
        select: { email: true, phone: true },
      });

      if (duplicate) {
        if (parentPayload.email && duplicate.email?.toLowerCase() === parentPayload.email.toLowerCase()) {
          return res.status(409).json({ message: `Parent email already exists: ${parentPayload.email}` });
        }

        if (parentPayload.phone && duplicate.phone === parentPayload.phone) {
          return res.status(409).json({ message: `Parent phone already exists: ${parentPayload.phone}` });
        }
      }
    }

    if (parentPayload.studentIds !== undefined) {
      const requestedIds = [...new Set(parentPayload.studentIds)];
      if (requestedIds.length !== parentPayload.studentIds.length) return res.status(400).json({ message: "A child can only be linked once" });
      const requestedStudents = await prisma.student.findMany({ where: { id: { in: requestedIds }, organizationId: query.organizationId }, select: { id: true, parentId: true } });
      if (requestedStudents.length !== requestedIds.length) return res.status(404).json({ message: "One or more selected children were not found" });
      if (requestedStudents.some((student) => student.parentId && student.parentId !== target.orbitId)) return res.status(409).json({ message: "A selected child is already linked to another parent" });
    }

    const parent = await prisma.$transaction(async (tx) => {
      const currentParent = await tx.parent.findUniqueOrThrow({where:{id:target.orbitId}})
      const fullName = parentPayload.fullName || parentPayload.firstName || parentPayload.lastName || parentPayload.middleName !== undefined
        ? buildCanonicalFullName({...currentParent,...parentPayload})
        : undefined;
      const updatedParent = await tx.parent.update({
        where: { id: target.orbitId },
        data: {
          ...(fullName !== undefined ? { fullName } : {}),
          ...(parentPayload.firstName !== undefined ? { firstName: parentPayload.firstName ? normalizeText(parentPayload.firstName) : null } : {}),
          ...(parentPayload.middleName !== undefined ? { middleName: parentPayload.middleName ? normalizeText(parentPayload.middleName) : null } : {}),
          ...(parentPayload.lastName !== undefined ? { lastName: parentPayload.lastName ? normalizeText(parentPayload.lastName) : null } : {}),
          ...(parentPayload.accessCode !== undefined ? { accessCode: normalizedAccessCode } : {}),
          ...(parentPayload.email !== undefined ? { email: parentPayload.email } : {}),
          ...(parentPayload.phone !== undefined ? { phone: parentPayload.phone } : {}),
          ...(parentPayload.physicalAddress !== undefined ? { physicalAddress: parentPayload.physicalAddress ? normalizeText(parentPayload.physicalAddress) : null } : {}),
          ...(parentPayload.mustChangePassword !== undefined ? { mustChangePassword: parentPayload.mustChangePassword } : {}),
          ...(parentPayload.photoData !== undefined ? { photoData: parentPayload.photoData } : {}),
          ...(parentPayload.photoSource !== undefined ? { photoSource: parentPayload.photoSource } : {}),
          ...(parentPayload.additionalEmails !== undefined ? { additionalEmails: [...new Set(parentPayload.additionalEmails.map(email => email.toLowerCase()))] } : {}),
          ...(parentPayload.familyContacts !== undefined ? { familyContacts: parentPayload.familyContacts as never } : {}),
        },
      });

      if (parentPayload.studentIds !== undefined) {
        const studentIds = [...new Set(parentPayload.studentIds)];
        await tx.student.updateMany({ where: { organizationId: query.organizationId, parentId: target.orbitId, id: { notIn: studentIds } }, data: { parentId: null } });
        await tx.student.updateMany({ where: { organizationId: query.organizationId, id: { in: studentIds } }, data: { parentId: target.orbitId } });
      }

      await createSyncEvent(tx, { organizationId: query.organizationId, appSlug, eventType: "parent.updated", entityType, entityId: target.orbitId, payload });
      await createAuditLog(tx, { organizationId: query.organizationId, action: `${appSlug.toLowerCase()}.parent.updated`, entityType, entityId: target.orbitId, metadata: { identifier: req.params.identifier, identifierType: query.identifierType } });

      return updatedParent;
    });

    return res.json({ entityType, orbitId: parent.id, updated: true, entity: parent });
  }

  if (entityType === "teacher") {
    const teacherPayload = payload as z.infer<typeof updateTeacherSchema>;
    const currentTeacher = await prisma.teacher.findUnique({
      where: { id: target.orbitId },
      select: { accessCode: true, employeeType: true },
    });
    let normalizedAccessCode = teacherPayload.accessCode ? normalizeAccessCode(teacherPayload.accessCode) : null;
    if (
      teacherPayload.accessCode === undefined
      && isTeachingEmployeeType(teacherPayload.employeeType)
      && currentTeacher?.accessCode?.toUpperCase().startsWith("ACC-EMP-")
    ) {
      normalizedAccessCode = await ensureAccessCode(prisma, "teacher", undefined, target.orbitId);
    }
    if (normalizedAccessCode) {
      const conflict = await findAccessCodeConflict(prisma, normalizedAccessCode);
      if (conflict && (conflict.entityType !== "teacher" || conflict.id !== target.orbitId)) {
        return res.status(409).json({ message: `Access code already exists: ${normalizedAccessCode}` });
      }
    }

    const duplicateFilters: Prisma.TeacherWhereInput[] = [];
    if (teacherPayload.email) {
      duplicateFilters.push({ email: { equals: teacherPayload.email, mode: "insensitive" } });
    }
    if (teacherPayload.phone) {
      duplicateFilters.push({ phone: teacherPayload.phone });
    }

    if (duplicateFilters.length > 0) {
      const duplicate = await prisma.teacher.findFirst({
        where: {
          organizationId: query.organizationId,
          id: { not: target.orbitId },
          OR: duplicateFilters,
        },
        select: { email: true, phone: true },
      });

      if (duplicate) {
        if (teacherPayload.email && duplicate.email?.toLowerCase() === teacherPayload.email.toLowerCase()) {
          return res.status(409).json({ message: `Teacher email already exists: ${teacherPayload.email}` });
        }

        if (teacherPayload.phone && duplicate.phone === teacherPayload.phone) {
          return res.status(409).json({ message: `Teacher phone already exists: ${teacherPayload.phone}` });
        }

      }
    }

    const teacher = await prisma.$transaction(async (tx) => {
      const fullName = teacherPayload.fullName || teacherPayload.firstName || teacherPayload.lastName || teacherPayload.middleName
        ? buildCanonicalFullName({...currentTeacher,...teacherPayload})
        : undefined;
      const updatedTeacher = await tx.teacher.update({
        where: { id: target.orbitId },
        data: {
          ...(fullName !== undefined ? { fullName } : {}),
          ...(teacherPayload.firstName !== undefined ? { firstName: teacherPayload.firstName ? normalizeText(teacherPayload.firstName) : null } : {}),
          ...(teacherPayload.middleName !== undefined ? { middleName: teacherPayload.middleName ? normalizeText(teacherPayload.middleName) : null } : {}),
          ...(teacherPayload.lastName !== undefined ? { lastName: teacherPayload.lastName ? normalizeText(teacherPayload.lastName) : null } : {}),
          ...(teacherPayload.accessCode !== undefined || normalizedAccessCode !== null ? { accessCode: normalizedAccessCode } : {}),
          ...(teacherPayload.email !== undefined ? { email: teacherPayload.email } : {}),
          ...(teacherPayload.phone !== undefined ? { phone: teacherPayload.phone } : {}),
          ...(teacherPayload.physicalAddress !== undefined ? { physicalAddress: teacherPayload.physicalAddress ? normalizeText(teacherPayload.physicalAddress) : null } : {}),
          ...(teacherPayload.subject !== undefined ? { subject: teacherPayload.subject ? normalizeText(teacherPayload.subject) : null } : {}),
          ...(teacherPayload.employeeType !== undefined ? { employeeType: teacherPayload.employeeType ? normalizeText(teacherPayload.employeeType) : null } : {}),
          ...(teacherPayload.department !== undefined ? { department: teacherPayload.department ? normalizeText(teacherPayload.department) : null } : {}),
          ...(teacherPayload.jobTitle !== undefined ? { jobTitle: teacherPayload.jobTitle ? normalizeText(teacherPayload.jobTitle) : null } : {}),
          ...(teacherPayload.mustChangePassword !== undefined ? { mustChangePassword: teacherPayload.mustChangePassword } : {}),
          ...(teacherPayload.photoData !== undefined ? { photoData: teacherPayload.photoData } : {}),
          ...(teacherPayload.photoSource !== undefined ? { photoSource: teacherPayload.photoSource } : {}),
        },
      });

      await createSyncEvent(tx, { organizationId: query.organizationId, appSlug, eventType: "teacher.updated", entityType, entityId: target.orbitId, payload });
      await createAuditLog(tx, { organizationId: query.organizationId, action: `${appSlug.toLowerCase()}.teacher.updated`, entityType, entityId: target.orbitId, metadata: { identifier: req.params.identifier, identifierType: query.identifierType } });

      return updatedTeacher;
    });

    return res.json({ entityType, orbitId: teacher.id, updated: true, entity: teacher });
  }

  const studentPayload = payload as z.infer<typeof updateStudentSchema>;
  const normalizedAccessCode = studentPayload.accessCode ? normalizeAccessCode(studentPayload.accessCode) : null;
  if (normalizedAccessCode) {
    const conflict = await findAccessCodeConflict(prisma, normalizedAccessCode);
    if (conflict && (conflict.entityType !== "student" || conflict.id !== target.orbitId)) {
      return res.status(409).json({ message: `Access code already exists: ${normalizedAccessCode}` });
    }
  }
  if (studentPayload.parentOrbitId) {
    const parent = await prisma.parent.findFirst({ where: { id: studentPayload.parentOrbitId, organizationId: query.organizationId } });
    if (!parent) return res.status(404).json({ message: "Parent not found" });
  }

  let resolvedClass: OrbitClassReference | null = null;
  if (studentPayload.classOrbitId) {
    resolvedClass = await prisma.class.findFirst({
      where: { id: studentPayload.classOrbitId, organizationId: query.organizationId },
      select: { id: true, name: true },
    });
    if (!resolvedClass) return res.status(404).json({ message: "Class not found" });
  } else if (studentPayload.className) {
    const requestedClassKey = normalizeClassKey(studentPayload.className);
    const classes = await prisma.class.findMany({
      where: { organizationId: query.organizationId },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    });
    resolvedClass = classes.find((klass) => normalizeClassKey(klass.name) === requestedClassKey) ?? null;
  }

  if (
    resolvedClass
    && studentPayload.className
    && normalizeClassKey(studentPayload.className) !== normalizeClassKey(resolvedClass.name)
  ) {
    return res.status(409).json({
      message: `Class name does not match the selected class: ${resolvedClass.name}`,
    });
  }
  const classUpdate = buildStudentClassUpdate(studentPayload, resolvedClass);

  const duplicateFilters: Prisma.StudentWhereInput[] = [];
  if (studentPayload.studentNumber) {
    duplicateFilters.push({ studentNumber: { equals: studentPayload.studentNumber, mode: "insensitive" } });
  }
  if (studentPayload.email) {
    duplicateFilters.push({ email: { equals: studentPayload.email, mode: "insensitive" } });
  }

  if (duplicateFilters.length > 0) {
    const duplicate = await prisma.student.findFirst({
      where: {
        organizationId: query.organizationId,
        id: { not: target.orbitId },
        OR: duplicateFilters,
      },
      select: { studentNumber: true, email: true },
    });

    if (duplicate) {
      if (studentPayload.studentNumber && duplicate.studentNumber?.toLowerCase() === studentPayload.studentNumber.toLowerCase()) {
        return res.status(409).json({ message: `Student number already exists: ${studentPayload.studentNumber}` });
      }

      if (studentPayload.email && duplicate.email?.toLowerCase() === studentPayload.email.toLowerCase()) {
        return res.status(409).json({ message: `Student email already exists: ${studentPayload.email}` });
      }
    }
  }

  const student = await prisma.$transaction(async (tx) => {
    const updatedStudent = await tx.student.update({
      where: { id: target.orbitId },
      data: {
        ...(studentPayload.firstName !== undefined ? { firstName: normalizeText(studentPayload.firstName) } : {}),
        ...(studentPayload.middleName !== undefined ? { middleName: studentPayload.middleName ? normalizeText(studentPayload.middleName) : null } : {}),
        ...(studentPayload.lastName !== undefined ? { lastName: normalizeText(studentPayload.lastName) } : {}),
        ...(studentPayload.gender !== undefined ? { gender: studentPayload.gender } : {}),
        ...(studentPayload.accessCode !== undefined ? { accessCode: normalizedAccessCode } : {}),
        ...(studentPayload.studentNumber !== undefined ? { studentNumber: studentPayload.studentNumber } : {}),
        ...(studentPayload.email !== undefined ? { email: studentPayload.email } : {}),
        ...(studentPayload.phone !== undefined ? { phone: studentPayload.phone } : {}),
        ...(studentPayload.dateOfBirth !== undefined ? { dateOfBirth: studentPayload.dateOfBirth } : {}),
        ...(studentPayload.status !== undefined ? { status: studentPayload.status } : {}),
        ...(studentPayload.mustChangePassword !== undefined ? { mustChangePassword: studentPayload.mustChangePassword } : {}),
        ...classUpdate,
        ...(studentPayload.parentOrbitId !== undefined ? { parentId: studentPayload.parentOrbitId } : {}),
        ...(studentPayload.photoData !== undefined ? { photoData: studentPayload.photoData } : {}),
        ...(studentPayload.photoSource !== undefined ? { photoSource: studentPayload.photoSource } : {}),
      },
    });

    await createSyncEvent(tx, { organizationId: query.organizationId, appSlug, eventType: "student.updated", entityType, entityId: target.orbitId, payload });
    await createAuditLog(tx, { organizationId: query.organizationId, action: `${appSlug.toLowerCase()}.student.updated`, entityType, entityId: target.orbitId, metadata: { identifier: req.params.identifier, identifierType: query.identifierType } });

    return updatedStudent;
  });

  return res.json({ entityType, orbitId: student.id, updated: true, entity: student });
}

export async function createRegistryEntity(req: Request, res: Response) {
  const appSlug = getAppSlug(req);
  if (!appSlug) {
    return res.status(401).json({ message: "Unauthorized integration request" });
  }

  const entityType = entityTypeSchema.parse(req.params.entityType);

  if (entityType === "family") {
    const payload = createFamilySchema.parse(req.body);
    const organization = await ensureOrganizationExists(payload.organizationId);
    if (!organization) return res.status(404).json({ message: "Organization not found" });

    const duplicateParent = await findDuplicateParent(payload.organizationId, { ...payload.parent, organizationId: payload.organizationId });
    if (duplicateParent) {
      return res.status(409).json({ message: "Family parent already exists", entityType, orbitId: duplicateParent.id });
    }

    for (const student of payload.students) {
      const duplicateStudent = await findDuplicateStudent(payload.organizationId, { ...student, organizationId: payload.organizationId });
      if (duplicateStudent) {
        return res.status(409).json({ message: "Family student already exists", entityType: "student", orbitId: duplicateStudent.id });
      }

      if (student.classOrbitId) {
        const klass = await prisma.class.findFirst({ where: { id: student.classOrbitId, organizationId: payload.organizationId } });
        if (!klass) return res.status(404).json({ message: "Class not found", classOrbitId: student.classOrbitId });
      }
    }

    const familyExternalId = buildGeneratedExternalId(appSlug, "family");
    const parentExternalId = buildGeneratedExternalId(appSlug, "parent");
    const studentExternalIds = payload.students.map(() => buildGeneratedExternalId(appSlug, "student"));
    const family = await prisma.$transaction(async (tx) => {
      const parentAccessCode = await ensureAccessCode(tx, "parent", payload.parent.accessCode);
      const parent = await tx.parent.create({
        data: {
          organizationId: payload.organizationId,
          fullName: buildCanonicalFullName(payload.parent),
          firstName: payload.parent.firstName ? normalizeText(payload.parent.firstName) : undefined,
          middleName: payload.parent.middleName ? normalizeText(payload.parent.middleName) : undefined,
          lastName: payload.parent.lastName ? normalizeText(payload.parent.lastName) : undefined,
          accessCode: parentAccessCode,
          email: payload.parent.email,
          phone: payload.parent.phone,
          physicalAddress: payload.parent.physicalAddress ? normalizeText(payload.parent.physicalAddress) : undefined,
          mustChangePassword: payload.parent.mustChangePassword,
          additionalEmails: [...new Set((payload.parent.additionalEmails ?? []).map(email => email.toLowerCase()))],
          familyContacts: (payload.parent.familyContacts ?? []) as never,
        },
      });

      const students = [];
      for (const [index, studentPayload] of payload.students.entries()) {
        const studentAccessCode = await ensureAccessCode(tx, "student", studentPayload.accessCode);
        const createdStudent = await tx.student.create({
          data: {
            organizationId: payload.organizationId,
            firstName: normalizeText(studentPayload.firstName),
            middleName: studentPayload.middleName ? normalizeText(studentPayload.middleName) : undefined,
            lastName: normalizeText(studentPayload.lastName),
            gender: studentPayload.gender,
            accessCode: studentAccessCode,
            studentNumber: studentPayload.studentNumber || studentExternalIds[index],
            email: studentPayload.email,
            phone: studentPayload.phone,
            dateOfBirth: studentPayload.dateOfBirth,
            status: studentPayload.status,
            mustChangePassword: studentPayload.mustChangePassword,
            className: studentPayload.className,
            parentId: parent.id,
            classId: studentPayload.classOrbitId,
          },
        });
        students.push(createdStudent);
      }

      await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType: "family", nexusEntityId: parent.id, externalId: familyExternalId });
      await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType: "parent", nexusEntityId: parent.id, externalId: parentExternalId });
      for (const [index, student] of students.entries()) {
        await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType: "student", nexusEntityId: student.id, externalId: studentExternalIds[index] });
      }
      await createSyncEvent(tx, { organizationId: payload.organizationId, appSlug, eventType: "family.created", entityType, entityId: parent.id, payload });
      await createAuditLog(tx, { organizationId: payload.organizationId, action: `${appSlug.toLowerCase()}.family.created`, entityType, entityId: parent.id, metadata: { familyExternalId, parentExternalId, studentExternalIds } });

      return { parent, students };
    }, {
      maxWait: 10_000,
      timeout: 30_000,
    });

    return res.status(201).json({
      entityType,
      orbitId: family.parent.id,
      externalId: familyExternalId,
      parentExternalId,
      studentExternalIds,
      counts: { parents: 1, students: family.students.length, families: 1 },
      entity: family,
    });
  }

  if (entityType === "parent") {
    const payload = createParentSchema.parse(req.body);
    const fullName = buildCanonicalFullName(payload);
    const organization = await ensureOrganizationExists(payload.organizationId);
    if (!organization) return res.status(404).json({ message: "Organization not found" });

    const duplicate = await findDuplicateParent(payload.organizationId, payload);
    if (duplicate) {
      return res.status(409).json({ message: "Parent already exists", entityType, orbitId: duplicate.id });
    }

    const externalId = buildGeneratedExternalId(appSlug, entityType);
    const parent = await prisma.$transaction(async (tx) => {
      const accessCode = await ensureAccessCode(tx, "parent", payload.accessCode);
      const createdParent = await tx.parent.create({
        data: {
          organizationId: payload.organizationId,
          fullName,
          firstName: payload.firstName ? normalizeText(payload.firstName) : undefined,
          middleName: payload.middleName ? normalizeText(payload.middleName) : undefined,
          lastName: payload.lastName ? normalizeText(payload.lastName) : undefined,
          accessCode,
          email: payload.email,
          phone: payload.phone,
          physicalAddress: payload.physicalAddress ? normalizeText(payload.physicalAddress) : undefined,
          mustChangePassword: payload.mustChangePassword,
          additionalEmails: [...new Set((payload.additionalEmails ?? []).map(email => email.toLowerCase()))],
          familyContacts: (payload.familyContacts ?? []) as never,
        },
      });

      await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType, nexusEntityId: createdParent.id, externalId });
      await createSyncEvent(tx, { organizationId: payload.organizationId, appSlug, eventType: "parent.created", entityType, entityId: createdParent.id, payload });
      await createAuditLog(tx, { organizationId: payload.organizationId, action: `${appSlug.toLowerCase()}.parent.created`, entityType, entityId: createdParent.id, metadata: { externalId } });

      return createdParent;
    });

    return res.status(201).json({ entityType, orbitId: parent.id, externalId, entity: parent });
  }

  if (entityType === "teacher") {
    const payload = createTeacherSchema.parse(req.body);
    const fullName = buildCanonicalFullName(payload);
    const organization = await ensureOrganizationExists(payload.organizationId);
    if (!organization) return res.status(404).json({ message: "Organization not found" });

    const duplicate = await findDuplicateTeacher(payload.organizationId, payload);
    if (duplicate) {
      return res.status(409).json({ message: "Teacher already exists", entityType, orbitId: duplicate.id });
    }

    const externalId = buildGeneratedExternalId(appSlug, entityType);
    const teacher = await prisma.$transaction(async (tx) => {
      const accessCode = await ensureAccessCode(tx, "teacher", payload.accessCode);
      const createdTeacher = await tx.teacher.create({
        data: {
          organizationId: payload.organizationId,
          fullName,
          firstName: payload.firstName ? normalizeText(payload.firstName) : undefined,
          middleName: payload.middleName ? normalizeText(payload.middleName) : undefined,
          lastName: payload.lastName ? normalizeText(payload.lastName) : undefined,
          accessCode,
          email: payload.email,
          phone: payload.phone,
          physicalAddress: payload.physicalAddress ? normalizeText(payload.physicalAddress) : undefined,
          subject: payload.subject,
        },
      });

      await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType, nexusEntityId: createdTeacher.id, externalId });
      await createSyncEvent(tx, { organizationId: payload.organizationId, appSlug, eventType: "teacher.created", entityType, entityId: createdTeacher.id, payload });
      await createAuditLog(tx, { organizationId: payload.organizationId, action: `${appSlug.toLowerCase()}.teacher.created`, entityType, entityId: createdTeacher.id, metadata: { externalId } });

      return createdTeacher;
    });

    return res.status(201).json({ entityType, orbitId: teacher.id, externalId, entity: teacher });
  }

  const payload = createStudentSchema.parse(req.body);
  const organization = await ensureOrganizationExists(payload.organizationId);
  if (!organization) return res.status(404).json({ message: "Organization not found" });

  if (payload.parentOrbitId) {
    const parent = await prisma.parent.findFirst({ where: { id: payload.parentOrbitId, organizationId: payload.organizationId } });
    if (!parent) return res.status(404).json({ message: "Parent not found" });
  }

  if (payload.classOrbitId) {
    const klass = await prisma.class.findFirst({ where: { id: payload.classOrbitId, organizationId: payload.organizationId } });
    if (!klass) return res.status(404).json({ message: "Class not found" });
  }

  const duplicate = await findDuplicateStudent(payload.organizationId, payload);
  if (duplicate) {
    return res.status(409).json({ message: "Student already exists", entityType, orbitId: duplicate.id });
  }

  const externalId = buildGeneratedExternalId(appSlug, entityType);
  const student = await prisma.$transaction(async (tx) => {
    const accessCode = await ensureAccessCode(tx, "student", payload.accessCode);
    const createdStudent = await tx.student.create({
      data: {
        organizationId: payload.organizationId,
        firstName: normalizeText(payload.firstName),
        middleName: payload.middleName ? normalizeText(payload.middleName) : undefined,
        lastName: normalizeText(payload.lastName),
        gender: payload.gender,
        accessCode,
        studentNumber: payload.studentNumber,
        email: payload.email,
        phone: payload.phone,
        dateOfBirth: payload.dateOfBirth,
        status: payload.status,
        mustChangePassword: payload.mustChangePassword,
        className: payload.className,
        parentId: payload.parentOrbitId,
        classId: payload.classOrbitId,
      },
    });

    await createExternalLink(tx, { organizationId: payload.organizationId, appSlug, entityType, nexusEntityId: createdStudent.id, externalId });
    await createSyncEvent(tx, { organizationId: payload.organizationId, appSlug, eventType: "student.created", entityType, entityId: createdStudent.id, payload });
    await createAuditLog(tx, { organizationId: payload.organizationId, action: `${appSlug.toLowerCase()}.student.created`, entityType, entityId: createdStudent.id, metadata: { externalId } });

    return createdStudent;
  });

  return res.status(201).json({ entityType, orbitId: student.id, externalId, entity: student });
}

export async function deleteRegistryEntity(req: Request, res: Response) {
  const appSlug = getAppSlug(req);
  if (!appSlug) {
    return res.status(401).json({ message: "Unauthorized integration request" });
  }

  const entityType = entityTypeSchema.parse(req.params.entityType);
  const query = deleteQuerySchema.parse(req.query);
  const target = await resolveEntityByIdentifier({
    organizationId: query.organizationId,
    appSlug,
    entityType,
    identifier: String(req.params.identifier),
    identifierType: query.identifierType,
  });

  if (!target) {
    return res.status(404).json({ message: "Entity not found for this application" });
  }

  const links = await prisma.externalLink.findMany({
    where: {
      organizationId: query.organizationId,
      entityType,
      nexusEntityId: target.orbitId,
    },
    select: { id: true, appSlug: true, externalId: true },
  });

  let removed:DeletedRegistryIdentity[]=[];
  try {
    removed = await prisma.$transaction(async (tx) => {
      const identities = await deleteEntity(tx, entityType, target.orbitId, query.organizationId, appSlug);
      await tx.syncEvent.create({
        data: {
          organizationId: query.organizationId,
          appSlug,
          eventType: `${entityType}.deleted`,
          entityType,
          entityId: target.orbitId,
          direction: "INBOUND",
          status: "PROCESSED",
          payload: { identifier: req.params.identifier, identifierType: query.identifierType } as never,
          processedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: query.organizationId,
          action: `${appSlug.toLowerCase()}.${entityType}.deleted`,
          entityType,
          entityId: target.orbitId,
          metadata: {
            identifier: req.params.identifier,
            identifierType: query.identifierType,
            removedExternalLinks: links,
          } as never,
        },
      });
      return identities;
    });
  } catch (error) {
    return res.status(409).json({
      message: "Entity cannot be deleted because it is still referenced by the ecosystem",
      details: error instanceof Error ? error.message : String(error),
    });
  }

  return res.json({ entityType, orbitId: target.orbitId, deleted: true, archived: entityType==='student'||entityType==='family', removed });
}

const recoverableArchiveBody=z.object({organizationId:z.string().min(1),reason:z.string().trim().min(10).max(1000),confirmation:z.enum(['ARCHIVER','RESTAURER']),stateId:z.string().optional(),generation:z.number().int().positive().optional()});
export async function archiveRegistryEntity(req:Request,res:Response){
 const body=recoverableArchiveBody.parse(req.body),kind=z.enum(['parent','student','teacher']).parse(req.params.entityType),actor=getAppSlug(req);
 if(actor!==AppSlug.KCS_NEXUS)return res.status(403).json({message:'Only verified Nexus administration can archive records here'});
 if(body.confirmation!=='ARCHIVER')return res.status(400).json({message:'Explicit archive confirmation is required'});
 try{return res.json(await archiveRegistryIdentity({organizationId:body.organizationId,kind,id:String(req.params.identifier),reason:body.reason,actor}))}
 catch(error){return res.status((error as any).status||500).json({message:error instanceof Error?error.message:'Archive failed'})}
}
export async function restoreRegistryEntity(req:Request,res:Response){
 const body=recoverableArchiveBody.parse(req.body),kind=z.enum(['parent','student','teacher']).parse(req.params.entityType),actor=getAppSlug(req);
 if(actor!==AppSlug.KCS_NEXUS)return res.status(403).json({message:'Only verified Nexus administration can restore records here'});
 if(body.confirmation!=='RESTAURER'||!body.stateId||!body.generation)return res.status(400).json({message:'The current archive version and explicit restore confirmation are required'});
 try{return res.json(await restoreRegistryIdentity({organizationId:body.organizationId,kind,id:String(req.params.identifier),stateId:body.stateId,generation:body.generation,reason:body.reason,actor}))}
 catch(error){return res.status((error as any).status||500).json({message:error instanceof Error?error.message:'Restoration failed'})}
}
