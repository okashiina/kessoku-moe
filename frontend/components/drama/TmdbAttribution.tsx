const TmdbAttribution: React.FC<{ className?: string }> = ({
  className = 'mt-12 text-xs text-faint',
}) => (
  <p className={className}>
    Metadata and artwork from{' '}
    <a
      className="underline"
      href="https://www.themoviedb.org"
      target="_blank"
      rel="noreferrer"
    >
      TMDB
    </a>
    . This product uses the TMDB API but is not endorsed or certified by TMDB.
  </p>
);

export default TmdbAttribution;
