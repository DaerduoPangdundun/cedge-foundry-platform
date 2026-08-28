export function StepHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="agent-studio__intro">
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  );
}
