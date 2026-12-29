import { ASHIF_PORTFOLIO_DATA } from './portfolioData';
import type { PortfolioData } from './types';

/**
 * Portfolio Data Adapter (Firebase-ready)
 * --------------------------------------
 * Currently serves Ashif's real portfolio data extracted from:
 * https://ashiftk423.github.io/ashifportfolio/
 *
 * To live-sync with your Firebase project later:
 * 1. `npm install firebase`
 * 2. Initialize Firebase with your `ashifportfolio-27f49` config via `.env.local`
 * 3. Read live Firestore collections inside `loadPortfolioData()` and fall back to
 *    `ASHIF_PORTFOLIO_DATA` if offline.
 */
export async function loadPortfolioData(): Promise<PortfolioData> {
  return Promise.resolve(ASHIF_PORTFOLIO_DATA);
}
