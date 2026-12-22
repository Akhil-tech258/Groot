import { SurfaceCard } from '../components/SurfaceCard';

export interface PlaceholderPageProps {
  heading: string;
  description: string;
}

export function PlaceholderPage({ heading, description }: PlaceholderPageProps) {
  return (
    <SurfaceCard>
      <h2 className="placeholder-heading">{heading}</h2>
      <p className="placeholder-copy">{description}</p>
    </SurfaceCard>
  );
}
