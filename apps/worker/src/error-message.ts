export function errorMessage(error: unknown): string {
  if (error instanceof AggregateError) {
    const causes = error.errors
      .map((cause) => (cause instanceof Error ? cause.message : String(cause)))
      .join('; ');
    return causes !== '' ? causes : error.name;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  if (error instanceof Error) {
    return error.name;
  }
  return String(error);
}
