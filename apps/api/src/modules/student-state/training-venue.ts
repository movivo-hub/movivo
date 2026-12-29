import {
  defaultVenueOf,
  type CoachedModality,
  type StudentProfile,
  type TrainingVenue,
} from '@movivo/shared';

export interface VenueChange {
  modality: CoachedModality;
  venue: TrainingVenue;
}

const VENUE_PLACES: Readonly<Record<TrainingVenue, string>> = {
  FULL_GYM: 'na academia',
  CONDO_GYM: 'na academia do condomínio',
  HOME: 'em casa',
  OUTDOOR: 'ao ar livre',
  TRACK: 'na pista',
  HYROX_GYM: 'no box de HYROX',
};

export function venuePlace(venue: TrainingVenue): string {
  return VENUE_PLACES[venue];
}

export function withVenues(
  profile: StudentProfile,
  changes: readonly VenueChange[],
): StudentProfile {
  const modalities = profile.modalities.map((practice) => ({
    ...practice,
    venue:
      changes.find((change) => change.modality === practice.modality)?.venue ??
      practice.venue ??
      defaultVenueOf(practice.modality, profile.venues),
  }));
  return { ...profile, modalities, venues: [...new Set(modalities.map(({ venue }) => venue))] };
}
