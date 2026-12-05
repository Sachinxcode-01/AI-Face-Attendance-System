import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, resolveRemoteApiBaseUrl } from "@/lib/rateLimit";

const demoLeadSchema = z.object({
  institutionName: z.string().trim().min(2, "Institution name is required").max(200),
  principalName: z.string().trim().min(2, "Principal / Dean name is required").max(120),
  contactPerson: z.string().trim().min(2, "Contact person name is required").max(120),
  email: z.string().trim().email("Valid institutional email is required").max(254),
  phone: z.string().trim().min(7, "Valid phone number is required").max(32),
  studentCount: z.string().trim().min(1, "Student count is required").max(40),
  teacherCount: z.string().trim().min(1, "Teacher count is required").max(40),
  notes: z.string().trim().max(2000).optional(),
  honeypot: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(req, "api-demo", 5, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, message: "Too many demo requests. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
    );
  }

  try {
    const body = await req.json();

    // Anti-bot check
    if (body.honeypot && body.honeypot.trim().length > 0) {
      return NextResponse.json({ success: true, message: "Request received" });
    }

    const validatedData = demoLeadSchema.parse(body);

    const HIGH_PRIORITY_COHORTS = new Set(["3000-8000", "8000-plus", "4000-plus"]);
    const isHighPriority = HIGH_PRIORITY_COHORTS.has(validatedData.studentCount);

    const leadPayload = {
      leadId: `DEMO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      type: "COLLEGE_DEMO_REQUEST",
      submittedAt: new Date().toISOString(),
      institution: {
        name: validatedData.institutionName,
        principal: validatedData.principalName,
        students: validatedData.studentCount,
        teachers: validatedData.teacherCount,
      },
      contact: {
        person: validatedData.contactPerson,
        email: validatedData.email,
        phone: validatedData.phone,
      },
      notes: validatedData.notes || "",
      status: "NEW_LEAD",
      priority: isHighPriority ? "HIGH" : "STANDARD",
      crmSource: "LANDING_BOOK_DEMO_MODAL",
    };

    console.info("[CRM Lead Capture] Demo booking accepted", {
      leadId: leadPayload.leadId,
      priority: leadPayload.priority,
      submittedAt: leadPayload.submittedAt,
    });

    // Remote schema adaptation for backend demoRequestSchema
    const remotePayload = {
      ...leadPayload,
      fullName: validatedData.contactPerson,
      email: validatedData.email,
      institution: validatedData.institutionName,
      campusSize: validatedData.studentCount,
      phone: validatedData.phone,
      notes: validatedData.notes || "",
    };

    // Forward to remote backend if configured and not a production localhost fallback
    const remoteApiUrl = resolveRemoteApiBaseUrl();
    if (remoteApiUrl) {
      try {
        const response = await fetch(`${remoteApiUrl}/api/demo`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "X-Request-ID": leadPayload.leadId,
                  },
                  body: JSON.stringify(remotePayload),
                  signal: AbortSignal.timeout(5000),
                });

              if (!response.ok) {
                const errData = await response.json().catch(() => null);
                return NextResponse.json(
                  {
                    success: false,
                    message:
                      errData?.detail ||
                      errData?.message ||
                      `Remote demo service returned status ${response.status}`,
                  },
            { status: response.status >= 400 && response.status < 500 ? response.status : 502 }
                );
              }
            } catch (err: unknown) {
              console.error("[CRM] Remote backend forward error:", err);
              return NextResponse.json(
                {
                  success: false,
                  message: "Unable to reach collegiate demo scheduling service. Please try again.",
                },
                { status: 504 }
              );
            }
          }

    return NextResponse.json(
            {
              success: true,
              message: "Campus demo requested successfully. Our collegiate solutions director will contact you within 24 hours.",
              leadId: leadPayload.leadId,
              data: leadPayload,
            },
            { status: 201 }
          );
        } catch (error) {
          if (error instanceof z.ZodError) {
            return NextResponse.json(
              { success: false, errors: error.flatten().fieldErrors },
              { status: 400 }
            );
          }
          return NextResponse.json(
            { success: false, message: "Internal server error processing demo request" },
            { status: 500 }
          );
        }
      }
