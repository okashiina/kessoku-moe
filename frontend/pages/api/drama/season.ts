import type { NextApiRequest, NextApiResponse } from 'next';

import { getSeason } from '@utility/tmdb';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const showId = Number(req.query.showId);
  const seasonNum = Number(req.query.season);

  if (
    !Number.isSafeInteger(showId) ||
    showId < 1 ||
    !Number.isSafeInteger(seasonNum) ||
    seasonNum < 0
  ) {
    res.status(400).json({ error: 'Invalid showId or season' });
    return;
  }

  try {
    const data = await getSeason(showId, seasonNum);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.status(200).json(data);
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch season data' });
  }
}
