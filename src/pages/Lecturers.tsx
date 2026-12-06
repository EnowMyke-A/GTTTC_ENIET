import { useMemo, useState, useEffect } from "react";
import LottieAnimation from "@/components/ui/lottie-animation";
import animationData from "@/components/animations/empty box3.json";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";

// Displays all courses assigned to a lecturer as badges
const LecturerCoursesBadges = ({
  lecturerId,
  courses,
}: {
  lecturerId: string;
  courses: any[];
}) => {
  const [assigned, setAssigned] = useState<string[]>([]);
  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("lecturer_courses")
        .select("course_id")
        .eq("lecturer_id", lecturerId);
      setAssigned(data ? data.map((lc: any) => lc.course_id) : []);
    })();
  }, [lecturerId]);
  if (!assigned.length) return null;
  return (
    <div className="flex gap-1 flex-wrap">
      {assigned.map((cid) => {
        const course = courses.find((c) => c.id === cid);
        return course ? (
          <Badge
            key={cid}
            variant="secondary"
            className="bg-muted text-primary text-[10px]"
          >
            {course.name} - {course.levels?.name || `Level ${course.level_id}`}
          </Badge>
        ) : null;
      })}
    </div>
  );
};

import {
  Plus,
  Building2,
  Trash2,
  Edit,
  Loader2,
  Clock,
  UserCheck,
  Mail,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loading } from "@/components/ui/loading";

interface Lecturer {
  id: string;
  user_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  photo_url: string | null;
  course_id: string | null;
  class_master: boolean;
  level_id: number | null;
  department_id: string | null;
  created_at: string;
}

interface Course {
  id: string;
  name: string;
  description: string | null;
  coefficient: number;
}

interface Department {
  id: string;
  name: string;
  abbreviation: string | null;
}

interface Level {
  id: number;
  name: string;
}

// Forgiving search helpers: ignore case, accents, punctuation and small typos
const normalizeSearchText = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const isSubsequence = (needle: string, haystack: string) => {
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index += 1;
    if (index === needle.length) return true;
  }
  return needle.length === 0;
};

// Levenshtein distance that stops early once the limit is exceeded
const editDistance = (a: string, b: string, limit: number) => {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length];
};

// Every word typed must loosely match at least one word of the given fields
// Returns 0 when there is no match, and a higher score the closer the match
const searchScore = (
  fields: (string | null | undefined)[],
  query: string
) => {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!tokens.length) return 1;

  const normalizedFields = fields
    .filter((field): field is string => !!field)
    .map((field) => normalizeSearchText(field))
    .filter(Boolean);
  const words = normalizedFields.flatMap((field) => field.split(" ")).filter(Boolean);
  if (!words.length) return 0;
  const joined = words.join(" ");

  let total = 0;
  for (const token of tokens) {
    const tokenScore = scoreToken(token, words, joined, normalizedFields);
    if (tokenScore <= 0) return 0;
    total += tokenScore;
  }
  return total;
};

const scoreToken = (
  token: string,
  words: string[],
  joined: string,
  normalizedFields: string[]
) => {
  if (normalizedFields.some((field) => field === token)) return 1000;
  if (words.some((word) => word === token)) return 600;
  if (words.some((word) => word.startsWith(token))) return 400;
  if (joined.includes(token)) return 300;
  if (words.some((word) => word.includes(token))) return 250;
  if (words.some((word) => word.length >= 2 && token.includes(word))) return 120;
  if (token.length >= 3 && words.some((word) => isSubsequence(token, word)))
    return 30;

  if (token.length >= 4) {
    const tolerance = 2;
    let best = 0;
    for (const word of words) {
      const distance = Math.min(
        editDistance(token, word, tolerance),
        editDistance(token, word.slice(0, token.length), tolerance)
      );
      if (distance === 1) best = Math.max(best, 120);
      else if (distance === 2) best = Math.max(best, 70);
    }
    return best;
  }

  return 0;
};

const Lecturers = () => {
  const [refreshKey, setRefreshKey] = useState(0);
  const [lecturers, setLecturers] = useState<Lecturer[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseSearch, setCourseSearch] = useState<string>("");
  const [departments, setDepartments] = useState<Department[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLecturer, setEditingLecturer] = useState<Lecturer | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formData, setFormData] = useState({
    full_name: "",
    phone: "",
    course_ids: [] as string[],
    class_master: false,
    department_id: "",
    level_id: "",
  });
  const [lecturerCourseAssignments, setLecturerCourseAssignments] = useState<
    { course_id: string; lecturer_id: string }[]
  >([]);
  const [initialFormData, setInitialFormData] = useState<
    typeof formData | null
  >(null);
  const { toast } = useToast();

  // Search and sort states
  const [searchTerm, setSearchTerm] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  useEffect(() => {
    fetchData();
    fetchLecturerCourseAssignments();
  }, []);

  const fetchLecturerCourseAssignments = async () => {
    const { data } = await supabase
      .from("lecturer_courses")
      .select("course_id, lecturer_id");
    setLecturerCourseAssignments(data || []);
  };

  const fetchData = async () => {
    try {
      const [
        lecturersResponse,
        coursesResponse,
        departmentsResponse,
        levelsResponse,
      ] = await Promise.all([
        supabase.from("lecturers").select("*").order("created_at"),

        // --- UPDATED SECTION ---
        supabase
          .from("courses")
          .select(
            `
            id, 
            name, 
            description, 
            coefficient, 
            level_id, 
            departments (
              id
            ),
            levels (
              id,
              name
            )
          `
          )
          .order("name"),
        // -----------------------

        supabase
          .from("departments")
          .select("id, name, abbreviation")
          .order("name"),
        supabase.from("levels").select("id, name").order("id"),
      ]);

      if (lecturersResponse.error) throw lecturersResponse.error;
      if (coursesResponse.error) throw coursesResponse.error;
      if (departmentsResponse.error) throw departmentsResponse.error;
      if (levelsResponse.error) throw levelsResponse.error;

      setLecturers(lecturersResponse.data || []);
      setCourses(coursesResponse.data || []);
      setDepartments(departmentsResponse.data || []);
      setLevels(levelsResponse.data || []);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setTimeout(() => {
        setLoading(false);
      }, 500);
    }
  };

  function toTitleCase(value: string): string {
    if (!value) return "";

    return value
      .split(/(\([^)]*\))/g) // split but keep bracketed parts
      .map((part) => {
        // If part is inside brackets, return as-is
        if (part.startsWith("(") && part.endsWith(")")) {
          return part;
        }

        // Title-case only non-bracket text
        return part
          .toLowerCase()
          .replace(/\b\w/g, (char) => char.toUpperCase());
      })
      .join("");
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (!editingLecturer) {
        toast({
          variant: "destructive",
          title: "Error",
          description:
            "Cannot create lecturers from admin panel. Lecturers must sign up themselves.",
        });
        return;
      }

      // Update lecturer info (not course_id)
      const updateData: any = {
        class_master: formData.class_master,
      };

      if (
        formData.class_master &&
        formData.department_id &&
        formData.level_id
      ) {
        updateData.department_id = formData.department_id;
        updateData.level_id = parseInt(formData.level_id);
      } else {
        updateData.department_id = null;
        updateData.level_id = null;
      }

      const { error: lecturerError } = await supabase
        .from("lecturers")
        .update(updateData)
        .eq("id", editingLecturer.id);
      if (lecturerError) throw lecturerError;

      // Update lecturer_courses assignments
      // Remove all current assignments for this lecturer
      await supabase
        .from("lecturer_courses")
        .delete()
        .eq("lecturer_id", editingLecturer.id);
      // Insert new assignments
      if (formData.course_ids.length > 0) {
        const inserts = formData.course_ids.map((course_id) => ({
          lecturer_id: editingLecturer.id,
          course_id,
        }));
        const { error: courseError } = await supabase
          .from("lecturer_courses")
          .insert(inserts);
        if (courseError) throw courseError;
      }

      toast({
        title: "Success",
        description: "Lecturer assignment updated successfully",
      });

      setDialogOpen(false);
      setFormData({
        full_name: "",
        phone: "",
        course_ids: [],
        class_master: false,
        department_id: "",
        level_id: "",
      });
      setEditingLecturer(null);
      await fetchData();
      await fetchLecturerCourseAssignments();
      setRefreshKey((k) => k + 1);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const deleteLecturer = async (id: string) => {
    setDeleting(true);
    try {
      const { error } = await supabase.from("lecturers").delete().eq("id", id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Lecturer deleted successfully",
      });

      fetchData();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  };

  const openEditDialog = async (lecturer: Lecturer) => {
    setEditingLecturer(lecturer);
    // Fetch assigned courses from lecturer_courses
    const { data: lecturerCourses, error } = await supabase
      .from("lecturer_courses")
      .select("course_id")
      .eq("lecturer_id", lecturer.id);
    const assignedCourseIds = lecturerCourses
      ? lecturerCourses.map((lc: any) => lc.course_id)
      : [];
    const loadedFormData = {
      full_name: lecturer.full_name,
      phone: lecturer.phone || "",
      course_ids: assignedCourseIds,
      class_master: lecturer.class_master,
      department_id: lecturer.department_id || "",
      level_id: lecturer.level_id?.toString() || "",
    };
    setFormData(loadedFormData);
    setInitialFormData(loadedFormData);
    setDialogOpen(true);
  };

  const openAddDialog = () => {
    setEditingLecturer(null);
    setFormData({
      full_name: "",
      phone: "",
      course_ids: [],
      class_master: false,
      department_id: "",
      level_id: "",
    });
    setInitialFormData(null);
    setDialogOpen(true);
  };

  // Whether this lecturer currently has any course assigned
  const hasExistingAssignments = editingLecturer
    ? lecturerCourseAssignments.some(
        (a) => a.lecturer_id === editingLecturer.id
      )
    : false;

  // Enable the submit button only once the form differs from the loaded values
  const hasChanges = useMemo(() => {
    if (!editingLecturer || !initialFormData) return false;
    const normalize = (ids: string[]) => [...ids].sort().join(",");
    return (
      normalize(formData.course_ids ?? []) !==
        normalize(initialFormData.course_ids ?? []) ||
      formData.class_master !== initialFormData.class_master ||
      formData.department_id !== initialFormData.department_id ||
      formData.level_id !== initialFormData.level_id
    );
  }, [formData, initialFormData, editingLecturer]);

  // All courses are listed; matching ones are ordered best match first
  const displayedCourses = useMemo(() => {
    const query = courseSearch.trim();
    if (!query) return courses;

    return courses
      .map((course: any) => ({
        course,
        score: searchScore(
          [
            course.name,
            course.levels?.name ? `level ${course.levels.name}` : null,
          ],
          query
        ),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.course);
  }, [courses, courseSearch]);

  // Other lecturers already assigned to a course (a course can have several)
  const getCourseLecturers = (courseId: string) => {
    return lecturerCourseAssignments
      .filter(
        (a) => a.course_id === courseId && a.lecturer_id !== editingLecturer?.id
      )
      .map((a) => lecturers.find((l) => l.id === a.lecturer_id))
      .filter((l): l is Lecturer => !!l);
  };

  const getClassName = (
    departmentId: string | null,
    levelId: number | null
  ) => {
    if (!departmentId || !levelId) return "No class assigned";

    const department = departments.find((d) => d.id === departmentId);
    const level = levels.find((l) => l.id === levelId);

    const deptAbbr = department?.abbreviation || department?.name || "Unknown";
    const levelName = level?.name || "Unknown";

    return `${deptAbbr}${levelName}`;
  };

  const isDepartmentLevelTaken = (departmentId: string, levelId: number) => {
    return lecturers.some(
      (lecturer) =>
        lecturer.class_master &&
        lecturer.department_id === departmentId &&
        lecturer.level_id === levelId &&
        lecturer.id !== editingLecturer?.id
    );
  };

  // Filtered and sorted data
  const filteredAndSortedLecturers = useMemo(() => {
    const query = searchTerm.trim();
    let filtered = lecturers;

    const scoreOf = (lecturer: Lecturer) =>
      searchScore(
        [
          lecturer.full_name,
          lecturer.email,
          lecturer.phone,
          getClassName(lecturer.department_id, lecturer.level_id),
        ],
        query
      );

    const byName = (a: Lecturer, b: Lecturer) => {
      const comparison = (a.full_name || "").localeCompare(
        b.full_name || "",
        undefined,
        { sensitivity: "base" }
      );
      return sortOrder === "asc" ? comparison : -comparison;
    };

    if (query) {
      return filtered
        .map((lecturer) => ({ lecturer, score: scoreOf(lecturer) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || byName(a.lecturer, b.lecturer))
        .map((entry) => entry.lecturer);
    }

    return [...filtered].sort(byName);
  }, [lecturers, searchTerm, sortOrder, departments, levels]);

  // Calculate pagination
  const totalPages = Math.ceil(
    filteredAndSortedLecturers.length / itemsPerPage
  );
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedLecturers = filteredAndSortedLecturers.slice(
    startIndex,
    endIndex
  );

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (loading) {
    return (
      <div className="md:p-4 space-y-6">
        {/* Header Skeleton */}
        <div className="flex justify-between items-start gap-4">
          <div className="space-y-2">
            <div className="h-8 w-32 bg-muted-foreground/5 animate-pulse rounded-md" />
            <div className="h-4 w-96 bg-muted-foreground/5 animate-pulse rounded-md" />
          </div>
        </div>

        {/* Card Grid Skeleton */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card
              key={i}
              className="shadow-none border-0 bg-muted-foreground/[0.01] flex flex-col"
            >
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="h-9 w-9 rounded-full bg-muted-foreground/5 animate-pulse" />
                  <div className="h-6 w-40 bg-muted-foreground/5 animate-pulse rounded-md" />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col flex-1">
                <div className="space-y-3 flex-1">
                  <div className="h-4 w-32 bg-muted-foreground/5 animate-pulse rounded-md" />
                  <div className="h-4 w-[100%] rounded-md bg-muted-foreground/5 animate-pulse" />
                </div>
                <div className="flex gap-2 mt-4">
                  <div className="h-8 flex-1 rounded-md bg-muted-foreground/5 animate-pulse" />
                  <div className="h-8 flex-1 rounded-md bg-muted-foreground/5 animate-pulse" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div key={refreshKey} className="md:p-4">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-muted-foreground/85">
            Lecturers
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground/80">
            Assign courses and designate class masters
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="text-sm gap-6">
            <DialogHeader>
              <DialogTitle className="text-muted-foreground/85">
                Edit Lecturer Assignment
              </DialogTitle>
              <DialogDescription className="text-muted-foreground/70 text-xs">
                Assign courses and designate class masters here.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Lecturer info */}
              <div className="bg-muted/30 p-3 rounded-lg space-y-2 border">
                <div>
                  <Label className="text-xs text-muted-foreground">Name</Label>
                  <p className="text-sm font-medium mt-1">
                    {formData.full_name}
                  </p>
                </div>
                {formData.phone && (
                  <div>
                    <Label className="text-xs text-muted-foreground">
                      Phone
                    </Label>
                    <p className="text-sm font-medium mt-1">{formData.phone}</p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Courses</Label>
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground/70 h-4 w-4" />
                  <Input
                    placeholder="Search courses..."
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    className="pl-10 search-input text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 mt-4 mb-5 max-h-[180px] overflow-y-auto border rounded-md p-2 bg-background">
                  {displayedCourses.length === 0 && (
                    <p className="text-xs text-muted-foreground/70 py-2 text-center">
                      No courses found.
                    </p>
                  )}
                  {displayedCourses.map((course) => {
                    const assignedLecturers = getCourseLecturers(course.id);
                    return (
                    <div
                      key={course.id}
                      className="flex items-center space-x-2"
                    >
                      <Checkbox
                        id={course.id}
                        checked={(formData.course_ids ?? []).includes(
                          course.id
                        )}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setFormData((prev) => ({
                              ...prev,
                              course_ids: [...prev.course_ids, course.id],
                            }));
                          } else {
                            setFormData((prev) => ({
                              ...prev,
                              course_ids: prev.course_ids.filter(
                                (id) => id !== course.id
                              ),
                            }));
                          }
                        }}
                      />
                      <Label htmlFor={course.id} className="text-xs font-light">
                        {course.name} -{" "}
                        {`L${course.levels?.name}` ||
                          `Level ${course.level_id}`}
                      </Label>
                      {assignedLecturers.length > 0 && (
                        <Badge
                          variant="secondary"
                          className="bg-muted text-muted-foreground/80 text-[10px] ml-auto"
                        >
                          {assignedLecturers
                            .map((l) => toTitleCase(l.full_name))
                            .join(", ")}
                        </Badge>
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="class_master"
                  checked={formData.class_master}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, class_master: !!checked })
                  }
                />
                <Label htmlFor="class_master" className="text-sm font-medium">
                  Designate as Class Master
                </Label>
              </div>

              {formData.class_master && (
                <div
                  className="space-y-4 p-3 border rounded-lg bg-muted/20 collapsible-content"
                  data-state="open"
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="department" className="text-xs">
                        Department
                      </Label>
                      <Select
                        value={formData.department_id}
                        onValueChange={(value) =>
                          setFormData({
                            ...formData,
                            department_id: value,
                            level_id: "",
                          })
                        }
                        required={formData.class_master}
                      >
                        <SelectTrigger className="text-sm">
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          {departments.map((department) => (
                            <SelectItem
                              key={department.id}
                              value={department.id}
                            >
                              {department.abbreviation || department.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="level" className="text-xs">
                        Level
                      </Label>
                      <Select
                        value={formData.level_id}
                        onValueChange={(value) =>
                          setFormData({ ...formData, level_id: value })
                        }
                        required={formData.class_master}
                        disabled={!formData.department_id}
                      >
                        <SelectTrigger className="text-sm">
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          {levels.map((level) => {
                            const isClassTaken =
                              formData.department_id &&
                              isDepartmentLevelTaken(
                                formData.department_id,
                                level.id
                              );

                            return (
                              <SelectItem
                                key={level.id}
                                value={level.id.toString()}
                                disabled={isClassTaken}
                              >
                                {level.name} {isClassTaken ? "(Taken)" : ""}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {formData.department_id && formData.level_id && (
                    <div className="text-xs text-muted-foreground">
                      Class:{" "}
                      {getClassName(
                        formData.department_id,
                        parseInt(formData.level_id)
                      )}
                    </div>
                  )}
                </div>
              )}

              <Button
                type="submit"
                className="w-full text-sm modal-button"
                disabled={submitting || !hasChanges}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {hasExistingAssignments ? "Updating..." : "Verifying..."}
                  </>
                ) : hasExistingAssignments ? (
                  "Apply Updates"
                ) : (
                  "Verify"
                )}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Search and Sort */}
      {lecturers.length > 0 && (
        <div className="bg-card rounded-lg p-4 mt-6 text-muted-foreground/85 border">
          <div className="flex flex-col md:flex-row gap-4 items-center">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground/70 h-4 w-4" />
              <Input
                placeholder="Search lecturers..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-10 search-input"
              />
            </div>

            <div className="flex flex-wrap gap-2 text-muted-foreground/85">
              <Button
                variant="outline"
                onClick={() => {
                  setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                  setCurrentPage(1);
                }}
                className="flex items-center gap-2 border-0 bg-muted hover:bg-accent/30"
              >
                <ArrowUpDown className="h-4 w-4" />
                {sortOrder === "asc" ? "A-Z" : "Z-A"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {lecturers.length === 0 ? (
        <Card className="shadow-[0] border-0">
          <CardContent className="py-12 pt-6">
            <div className="text-center space-y-4">
              <LottieAnimation
                animationData={animationData}
                width={300}
                height={300}
                loop={true}
                autoplay={true}
                className="m-auto mt-8"
              />
              <div className="space-y-2">
                <h3 className="font-medium text-muted-foreground/85">
                  No Lecturers Found
                </h3>
                <p className="text-sm text-muted-foreground/80 max-w-md mx-auto">
                  No lecturers have signed up yet. Lecturers can create their
                  own accounts through the sign-up page.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {filteredAndSortedLecturers.length === 0 && (
            <div className="text-center py-16 text-sm text-muted-foreground/80">
              No lecturers found matching your search.
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 mt-6">
            {paginatedLecturers.map((lecturer) => (
              <Card key={lecturer.id} className="shadow-[0] flex flex-col">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg ellipse">
                    <div className="bg-muted p-[12px] rounded-[50%]">
                      <UserCheck className="h-4 w-4 text-primary" />
                    </div>
                    <span className="truncate text-muted-foreground/85">
                      {toTitleCase(lecturer.full_name)}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col flex-1">
                  <div className="space-y-3 flex-1">
                    {lecturer.email && (
                      <div className="flex items-center gap-2 p-2 pb-0">
                        <Mail className="h-4 w-4 text-muted-foreground/80" />
                        <span className="text-sm text-muted-foreground/80">
                          {lecturer.email}
                        </span>
                      </div>
                    )}
                    {lecturer.phone && (
                      <div>
                        <span className="text-sm font-medium">Phone:</span>
                        <span className="text-sm text-muted-foreground ml-2">
                          {lecturer.phone}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 min-h-[32px]">
                      <LecturerCoursesBadges
                        lecturerId={lecturer.id}
                        courses={courses}
                      />
                      {lecturer.class_master &&
                        lecturer.department_id &&
                        lecturer.level_id && (
                          <div className="flex items-center gap-2">
                            <div className="mt-1">
                              <Badge
                                variant={"secondary"}
                                className="bg-muted text-primary hover:bg-accent/30"
                              >
                                {getClassName(
                                  lecturer.department_id,
                                  lecturer.level_id
                                )}
                                &nbsp; Class Master
                              </Badge>
                            </div>
                          </div>
                        )}
                      {lecturerCourseAssignments.filter(
                        (a) => a.lecturer_id === lecturer.id
                      ).length === 0 && (
                        <div>
                          <div className="mt-1">
                            <Badge
                              variant={"destructive"}
                              className="text-destructive bg-destructive/10"
                            >
                              Unverified Lecturer
                            </Badge>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 mt-4 modal-button">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(lecturer)}
                      className="flex-1 border-0 bg-primary text-primary-foreground hover:bg-primary/95 hover:text-primary-foreground"
                    >
                      <Edit className="h-4 w-4 mr-1" />
                      {lecturerCourseAssignments.filter(
                        (a) => a.lecturer_id === lecturer.id
                      ).length === 0
                        ? "Verify"
                        : "Edit"}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setDeleteId(lecturer.id);
                        setDeleteOpen(true);
                      }}
                      className="flex-1 bg-muted hover:bg-accent/30 text-accent-foreground"
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-12 text-muted-foreground/80">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1}
                className="bg-muted border-0 hover:bg-accent/30"
              >
                <ChevronLeft className="h-4 w-4 mr-1" />
                Previous
              </Button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                  (page) => {
                    // Show first page, last page, current page, and pages around current
                    const showPage =
                      page === 1 ||
                      page === totalPages ||
                      (page >= currentPage - 1 && page <= currentPage + 1);

                    const showEllipsis =
                      (page === currentPage - 2 && currentPage > 3) ||
                      (page === currentPage + 2 &&
                        currentPage < totalPages - 2);

                    if (showEllipsis) {
                      return (
                        <span key={page} className="px-2 text-muted-foreground">
                          ...
                        </span>
                      );
                    }

                    if (!showPage) return null;

                    return (
                      <Button
                        key={page}
                        variant={currentPage === page ? "default" : "outline"}
                        size="sm"
                        onClick={() => handlePageChange(page)}
                        className={
                          currentPage === page
                            ? "bg-primary text-primary-foreground hover:bg-primary/90"
                            : "bg-muted border-0 hover:bg-accent/30"
                        }
                      >
                        {page}
                      </Button>
                    );
                  }
                )}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="bg-muted border-0 hover:bg-accent/30"
              >
                Next
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          )}
        </>
      )}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-muted-foreground/85">
              Delete lecturer?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground/80">
              This action cannot be undone and will permanently remove this
              lecturer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteId) deleteLecturer(deleteId);
                setDeleteOpen(false);
              }}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Lecturers;
