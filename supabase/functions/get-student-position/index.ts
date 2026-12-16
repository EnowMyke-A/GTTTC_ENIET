import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const round2 = (value: number) => Math.round(value * 100) / 100;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    console.log("get-student-position function called", new Date().toISOString());

    const { studentId, termId, academicYearId, departmentId, levelId } =
      await req.json();
    console.log("Request parameters:", {
      studentId,
      termId,
      academicYearId,
      departmentId,
      levelId,
    });

    if (!studentId || !termId || !academicYearId) {
      return jsonResponse(
        {
          error:
            "Missing required parameters: studentId, termId, academicYearId",
        },
        400,
      );
    }

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
        Deno.env.get("SUPABASE_ANON_KEY") ??
        "",
    );

    // Find the student's class for this academic year.
    // A class = one department + one level + one academic year.
    let classLevelId: number | string | null = levelId ?? null;
    let classDepartmentId: string | null = departmentId ?? null;

    const { data: ownClassRows, error: ownClassError } = await supabaseClient
      .from("class_students")
      .select("level_id, students!inner(department_id)")
      .eq("student_id", studentId)
      .eq("academic_year_id", academicYearId)
      .limit(1);

    if (ownClassError) {
      console.error("Error fetching student class:", ownClassError);
      throw ownClassError;
    }

    const ownClass = ownClassRows?.[0];
    if (ownClass) {
      classLevelId = (ownClass as any).level_id;
      classDepartmentId = (ownClass as any).students?.department_id ?? null;
    }

    // Get all classmates in the same class and same academic year.
    let studentIds: string[] = [studentId];

    if (classLevelId !== null && classDepartmentId) {
      const { data: classStudents, error: studentsError } = await supabaseClient
        .from("class_students")
        .select("student_id, students!inner(department_id)")
        .eq("academic_year_id", academicYearId)
        .eq("level_id", classLevelId)
        .eq("students.department_id", classDepartmentId);

      if (studentsError) {
        console.error("Error fetching class students:", studentsError);
        throw studentsError;
      }

      const ids = new Set<string>([studentId]);
      for (const row of classStudents || []) {
        if (row.student_id) ids.add(row.student_id);
      }
      studentIds = Array.from(ids);
    }

    console.log("Class students:", studentIds);

    // Fetch marks for all classmates in one query (same term + academic year).
    const { data: marksRows, error: marksError } = await supabaseClient
      .from("marks")
      .select(
        `
        student_id,
        ca_score,
        exam_score,
        courses!inner(coefficient)
      `,
      )
      .in("student_id", studentIds)
      .eq("term_id", termId)
      .eq("academic_year_id", academicYearId);

    if (marksError) {
      console.error("Error fetching marks:", marksError);
      throw marksError;
    }

    // Same weighted average formula as the report card:
    // sum(((ca + exam) / 2) * coefficient) / sum(coefficient)
    const totals = new Map<string, { weighted: number; coef: number }>();

    for (const row of marksRows || []) {
      const ca = row.ca_score || 0;
      const exam = row.exam_score || 0;
      const average = (ca + exam) / 2;
      const coef = row.courses?.coefficient || 1;

      const current = totals.get(row.student_id) || { weighted: 0, coef: 0 };
      current.weighted += average * coef;
      current.coef += coef;
      totals.set(row.student_id, current);
    }

    const studentAverages = studentIds.map((id) => {
      const total = totals.get(id);
      const average = total && total.coef > 0 ? total.weighted / total.coef : 0;
      return { studentId: id, average: round2(average) };
    });

    const target = studentAverages.find((s) => s.studentId === studentId);
    const studentAverage = target ? target.average : 0;

    // Rank: 1 + number of classmates with a strictly higher average.
    // Equal averages share the same rank.
    const higherCount = studentAverages.filter(
      (s) => s.average > studentAverage + 1e-9,
    ).length;
    const position = higherCount + 1;
    const totalStudents = studentAverages.length;

    console.log("Final position data:", {
      position,
      totalStudents,
      studentAverage,
    });

    return jsonResponse({
      position,
      totalStudents,
      average: studentAverage,
    });
  } catch (error: any) {
    console.error("Error in get-student-position function:", error);
    return jsonResponse(
      { error: error?.message || "Failed to get student position" },
      500,
    );
  }
});
