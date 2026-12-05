import { z } from "zod";
import { DEPARTMENTS } from "@/lib/constants/departments";

// Statutory & contact regex definitions
export const PHONE_REGEX = /^[0-9+() -]{10,15}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const AADHAAR_REGEX = /^\d{12}$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACC_REGEX = /^\d{9,18}$/;

export const LanguageEnum = z.enum(["Hindi", "English", "Gujarati"]);
export const SystemRoleEnum = z.enum([
  "TEAM_MEMBER",
  "TEAM_LEADER",
  "BRANCH_MANAGER",
  "HOD",
  "HR_ADMIN",
  "ADMIN",
  "SUPER_ADMIN",
]);
export const SalaryEntityEnum = z.enum(["BSPL", "BSAPL"]);
export const EmployeeStatusEnum = z.enum([
  "ACTIVE",
  "ONBOARDING",
  "ON_LEAVE",
  "TERMINATED",
]);

// Step 1: Personal Details Schema (Only First Name and Last Name are mandatory)
export const step1PersonalSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  middleName: z.string().trim().optional().nullable(),
  lastName: z.string().trim().min(1, "Last name is required"),
  dateOfBirth: z.string().trim().optional(),
  gender: z.string().trim().optional().default("Male"),
  nationality: z.string().trim().optional().default("Indian"),
  maritalStatus: z.string().trim().optional().default("Single"),
  contactNumber: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || PHONE_REGEX.test(val), {
      message: "Enter a valid 10-digit mobile number",
    }),
  personalEmail: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || z.string().email().safeParse(val).success, {
      message: "Enter a valid personal email address",
    }),
  permanentAddress: z.string().trim().optional(),
  currentAddress: z.string().trim().optional(),
});

// Step 2: Education & Skills Schema (All Optional)
export const step2EducationSchema = z.object({
  educationQualification: z.string().trim().optional(),
  professionalCertifications: z.string().trim().optional(),
  keySkills: z.string().trim().optional(),
  languagesKnown: z.array(LanguageEnum).optional().default(["Hindi", "English"]),
});

// Step 3: Emergency & Family Schema (All Optional)
export const step3EmergencySchema = z.object({
  emergencyFirstName: z.string().trim().optional(),
  emergencyLastName: z.string().trim().optional(),
  emergencyNumber: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || PHONE_REGEX.test(val), {
      message: "Enter a valid emergency contact number",
    }),
  emergencyRelationship: z.string().trim().optional(),
});

// Step 4: Department & Access Hierarchy Schema (Work Email and Employee ID are mandatory)
export const step4DepartmentSchema = z.object({
  employeeId: z.string().trim().min(1, "Employee ID is required (e.g. BE-EMP-001)"),
  dateOfJoining: z.string().trim().optional(),
  department: z.string().trim().optional().default("Sales"),
  designation: z.string().trim().optional(),
  workEmail: z.string().trim().email("Enter a valid company work email"),
  employmentType: z.string().trim().optional().default("Full-Time"),
  previousEmployer: z.string().trim().optional(),
  totalExperience: z.string().trim().optional(),
  branch: z.string().trim().optional().default("Ahmedabad (Head Office)"),
  systemRole: SystemRoleEnum.optional().default("TEAM_MEMBER"),
  branchManagerId: z.string().optional().nullable(),
  teamLeaderId: z.string().optional().nullable(),
  reportingManagerId: z.string().optional().nullable(),
  monthlyTarget: z.coerce.number().optional().nullable(),
});

// Step 5: Bank & Statutory Details Schema (All Optional, with conditional PF number)
export const step5BankSchema = z.object({
  bankAccountNumber: z.string().trim().optional(),
  bankName: z.string().trim().optional(),
  ifscCode: z.string().trim().toUpperCase().optional(),
  panNumber: z.string().trim().toUpperCase().optional(),
  aadhaarNumber: z.string().trim().optional(),
  passportNumber: z.string().trim().optional(),
  drivingLicenseNumber: z.string().trim().optional(),
  salaryEntity: SalaryEntityEnum.optional().default("BSPL"),
  pfApplicable: z.boolean().default(true),
  pfNumber: z.string().trim().optional().nullable(),
  esicNumber: z.string().trim().optional(),
  uanNumber: z.string().trim().optional(),
  medicalInsuranceNumber: z.string().trim().optional(),
});

// Step 6: Documents Schema (All Optional)
export const step6DocumentsSchema = z.object({
  passbookChequeUrl: z.string().optional(),
  secondaryEduProofUrl: z.string().optional(),
  graduationMarkSheetsUrl: z.string().optional(),
  offerRelievingLettersUrl: z.string().optional(),
  panCardCopyUrl: z.string().optional(),
  addressAgeProofUrl: z.string().optional(),
  bankStatementUrl: z.string().optional(),
  salarySlipsUrl: z.string().optional(),
  passportPhotoUrl: z.string().optional(),
});

// Complete Combined Employee Form Schema
export const employeeFormSchema = step1PersonalSchema
  .merge(step2EducationSchema)
  .merge(step3EmergencySchema)
  .merge(step4DepartmentSchema)
  .merge(step5BankSchema)
  .merge(step6DocumentsSchema);

export type EmployeeFormData = z.infer<typeof employeeFormSchema>;
export type Step1PersonalData = z.infer<typeof step1PersonalSchema>;
export type Step2EducationData = z.infer<typeof step2EducationSchema>;
export type Step3EmergencyData = z.infer<typeof step3EmergencySchema>;
export type Step4DepartmentData = z.infer<typeof step4DepartmentSchema>;
export type Step5BankData = z.infer<typeof step5BankSchema>;
export type Step6DocumentsData = z.infer<typeof step6DocumentsSchema>;
