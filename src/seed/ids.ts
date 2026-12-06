// Deterministic ids for the syllabus tree, shared by the seeder and the demo
// question bank so a renamed topic can never silently orphan its questions.

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function subjectId(subject: string): string {
  return slug(subject);
}

export function chapterId(subject: string, chapter: string): string {
  return `${subjectId(subject)}/${slug(chapter)}`;
}

export function topicId(subject: string, chapter: string, topic: string): string {
  return `${chapterId(subject, chapter)}/${slug(topic)}`;
}
