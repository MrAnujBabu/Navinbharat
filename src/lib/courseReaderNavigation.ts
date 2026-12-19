/** PDF Back reconstructs the exact subject/chapter list, including deep links. */
export function myCourseReturnUrl(courseId: string | null | undefined, chapter: string | null, path: string | null, lessonChapter?: string | null) {
  const params = new URLSearchParams();
  const restoreChapter = chapter || lessonChapter;
  if (restoreChapter) params.set("chapter", restoreChapter);
  if (path) params.set("path", path);
  const qs = params.toString();
  return `/my-courses/${courseId}${qs ? `?${qs}` : ""}`;
}
