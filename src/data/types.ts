export type CheckpointId =
  | 'identity'
  | 'skills'
  | 'projects-a'
  | 'projects-b'
  | 'experience'
  | 'certificates';

export type VehicleType = 'car' | 'drone';

export interface ProfileData {
  name: string;
  brand: string;
  role: string;
  headline: string;
  bio: string;
  location: string;
  photoUrl: string;
  cvUrl: string;
  phone: string;
  whatsapp: string;
  email: string;
  socials: {
    github: string;
    linkedin: string;
    instagram: string;
  };
  stats: Array<{ label: string; value: string }>;
}

export interface ProjectData {
  id: string;
  code: string;
  title: string;
  category: string;
  summary: string;
  points: string[];
  accent: string;
  liveUrl?: string;
  badge?: string;
}

export interface SkillData {
  name: string;
  category: string;
  accent: string;
}

export interface ExperienceData {
  role: string;
  company: string;
  period: string;
  points: string[];
  accent: string;
}

export interface EducationData {
  degree: string;
  institution: string;
  period: string;
  location: string;
}

export interface CertificateData {
  id: string;
  code: string;
  title: string;
  issuer: string;
  date: string;
  note?: string;
  accent: string;
}

export interface CheckpointMeta {
  id: CheckpointId;
  index: number;
  code: string;
  title: string;
  subtitle: string;
  z: number;
  accent: string;
}

export interface PortfolioData {
  isDemoData: boolean;
  sourceUrl: string;
  profile: ProfileData;
  skills: SkillData[];
  projects: ProjectData[];
  experience: ExperienceData[];
  education: EducationData[];
  certificates: CertificateData[];
  checkpoints: CheckpointMeta[];
}
