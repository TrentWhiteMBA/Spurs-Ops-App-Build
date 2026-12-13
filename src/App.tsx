import React, { useState, useRef, useEffect, useId } from 'react';
import {
  Calendar as CalendarIcon, CheckCircle2, AlertOctagon,
  Plus, ChevronLeft, ChevronRight, Users, X,
  UserPlus, UploadCloud, Volume2, VolumeX, Sparkles,
  ArrowRight, RotateCcw, Home, CalendarCheck,
  BookmarkPlus, Edit3, Strikethrough, Sofa, Wrench, Activity,
  MessageSquare, Send, Trophy, Search, ShieldCheck, Lock, Unlock, Clock, PhoneOff, Bell,
  Layers, Music, Disc
} from 'lucide-react';
import {
  mountVaultTriggerScene,
  mountTrophyRevealScene,
  mountStrikeHoopScene,
} from './three/spursThreeEngines';

// --- TYPES (FIRESTORE-READY DOCUMENT SCHEMAS) ---
type ArenaLevel = 'EVENT LEVEL' | 'CHARTER' | 'PLAZA' | 'TERRACE' | 'BALCONY' | 'HOT SHEET';
type DeptOwner = 'ARENA OPS' | 'GREG / FURNITURE';
type CheckInShift = 'AM' | 'MID' | 'EVENT';
type ShiftBlock = CheckInShift | 'OFF' | 'CALL-IN';
type ScheduleWeekStatus = 'WEEK 1: FINAL SCHEDULE' | 'WEEK 2: DRAFT SCHEDULE';
type ArenaThemeMode = 'SPURS_SILVER' | 'FIESTA_CLASSIC';
type MusicTrackMode = 'OFF' | 'WARMUP' | 'CRUNCH_TIME';

export interface TaskItem {
  id: string;
  level: ArenaLevel;
  text: string;
  assignedTo: string | null;
  assignedShift?: ShiftBlock;
  targetShiftBlock?: CheckInShift;
  status: 'open' | 'claimed' | 'completed' | 'missed' | 'cancelled';
  time: string;
  dept: DeptOwner;
  roomTag?: string;
  modNote?: string;
}

export interface PresetTemplate {
  id: string;
  title: string;
  category: 'GAMEDAY / BOWL' | 'STAR & LOCKER ROOMS' | 'FAN ZONE & BALCONY' | 'ADA & CONCERT';
  level: ArenaLevel;
  dept: DeptOwner;
  roomTag?: string;
  defaultTargetShift?: CheckInShift;
  items: { text: string; dept: DeptOwner; cancelled?: boolean }[];
}

export interface CrewMember {
  id: string;
  name: string;
  role: 'LEAD' | 'CREW' | 'RIGGER' | 'TECH' | 'MANAGEMENT';
  category: 'LEADS' | 'CREW' | 'SPECIALTY';
  shift: ShiftBlock;
  callTime: string;
  isOnFloor: boolean;
  isCallInOut?: boolean;
  callInReason?: string;
  replacedBy?: string;
}

export interface DateScheduleAssignment {
  shift: ShiftBlock;
  callTime: string;
  isCallInOut?: boolean;
  callInReason?: string;
  replacedBy?: string;
}

export interface CalendarEvent {
  id: string;
  dateKey: string;
  title: string;
  opponent?: string;
  config: 'CLASSIC COURT' | 'CUP COURT' | 'CONCERT' | 'EXPO' | 'RENTAL COURT' | 'OFF';
  isHome: boolean;
  time: string;
  resultOrTime: string;
  leads: string;
  tasks: TaskItem[];
}

export interface AuditEntry {
  id: string;
  operator: string;
  shift: ShiftBlock;
  action: string;
  target: string;
  timestamp: string;
}

export interface FloorMessage {
  id: string;
  sender: string;
  role: string;
  shift: ShiftBlock;
  text: string;
  timestamp: string;
  isLead?: boolean;
}

export interface AssignmentNotification {
  id: string;
  targetUserId?: string;
  targetShift?: CheckInShift;
  targetLabel: string;
  assignedBy: string;
  taskId: string;
  taskText: string;
  level: ArenaLevel;
  roomTag?: string;
  timestamp: string;
  readByUserIds: string[];
  dingPlayedForUserIds: string[];
}

const STORAGE_KEYS = {
  ROSTER: 'spurs_ops_roster_v2',
  EVENTS: 'spurs_ops_events_v2',
  PRESETS: 'spurs_ops_presets_v2',
  AUDIT: 'spurs_ops_audit_v2',
  COMMS: 'spurs_ops_comms_v2',
  WEEK_STATUS: 'spurs_ops_week_status_v1',
  SHIFT_OVERRIDES: 'spurs_ops_shift_overrides_v1',
  NOTIFS: 'spurs_ops_notifs_v1',
};

const DEFAULT_CALL_TIMES: Record<ShiftBlock, string> = {
  AM: '3:30 AM - 12:00 PM',
  MID: '11:00 AM - 7:00 PM',
  EVENT: '5:00 PM - 12:30 AM',
  OFF: 'OFF TODAY',
  'CALL-IN': 'CALL-IN OUT TODAY',
};

function toCheckInShift(shift: ShiftBlock): CheckInShift {
  return shift === 'AM' || shift === 'MID' || shift === 'EVENT' ? shift : 'AM';
}

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

interface LegacyNotification {
  id: string;
  targetUserId?: string;
  targetUserName?: string;
  targetShift?: CheckInShift;
  targetLabel?: string;
  assignedBy: string;
  taskId: string;
  taskText: string;
  level: ArenaLevel;
  roomTag?: string;
  timestamp: string;
  read?: boolean;
  dingPlayed?: boolean;
  readByUserIds?: string[];
  dingPlayedForUserIds?: string[];
}

function normalizeNotifications(stored: LegacyNotification[]): AssignmentNotification[] {
  if (!Array.isArray(stored)) return [];
  return stored.map(n => ({
    id: n.id,
    targetUserId: n.targetUserId,
    targetShift: n.targetShift,
    targetLabel: n.targetLabel || n.targetUserName || (n.targetShift ? `${n.targetShift} SHIFT SQUAD` : 'CREW'),
    assignedBy: n.assignedBy,
    taskId: n.taskId,
    taskText: n.taskText,
    level: n.level,
    roomTag: n.roomTag,
    timestamp: n.timestamp,
    readByUserIds: Array.isArray(n.readByUserIds)
      ? n.readByUserIds
      : n.read && n.targetUserId
      ? [n.targetUserId]
      : [],
    dingPlayedForUserIds: Array.isArray(n.dingPlayedForUserIds)
      ? n.dingPlayedForUserIds
      : n.dingPlayed && n.targetUserId
      ? [n.targetUserId]
      : [],
  }));
}

function computeShiftCountdown(shift: ShiftBlock, callTime: string): {
  display: string;
  endLabel: string;
  isUrgent: boolean;
  isEnded: boolean;
} {
  if (shift === 'OFF' || shift === 'CALL-IN') {
    return { display: 'OFF DUTY', endLabel: shift, isUrgent: false, isEnded: false };
  }

  const now = new Date();
  let endHour = 12;
  let endMinute = 0;
  let endLabel = '12:00 PM';

  const endMatch = callTime.match(/-\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (endMatch) {
    let h = parseInt(endMatch[1], 10);
    const m = parseInt(endMatch[2], 10);
    const mer = endMatch[3].toUpperCase();
    endLabel = `${h}:${String(m).padStart(2, '0')} ${mer}`;
    if (mer === 'PM' && h !== 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    endHour = h;
    endMinute = m;
  } else if (shift === 'MID') {
    endHour = 19;
    endMinute = 0;
    endLabel = '7:00 PM';
  } else if (shift === 'EVENT') {
    endHour = 0;
    endMinute = 30;
    endLabel = '12:30 AM';
  }

  const target = new Date(now);
  target.setHours(endHour, endMinute, 0, 0);

  if (endHour < 6 && now.getHours() >= 12) {
    target.setDate(target.getDate() + 1);
  }

  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { display: '00:00:00', endLabel: `ENDED (${endLabel})`, isUrgent: true, isEnded: true };
  }

  const totalSec = Math.floor(diffMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const formatted = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return {
    display: formatted,
    endLabel: `ENDS ${endLabel}`,
    isUrgent: totalSec <= 1800,
    isEnded: false
  };
}

const INITIAL_ROSTER: CrewMember[] = [
  { id: 'l1', name: 'MICHAEL VILLA', role: 'LEAD', category: 'LEADS', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 'l2', name: 'TRENTON SAEGER', role: 'LEAD', category: 'LEADS', shift: 'MID', callTime: '2:00 PM - EOC', isOnFloor: true },
  { id: 'l3', name: 'DAVID REYES', role: 'LEAD', category: 'LEADS', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'l4', name: 'JAY J GONZALES', role: 'LEAD', category: 'LEADS', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'l5', name: 'CINDY CASTANEDA', role: 'LEAD', category: 'LEADS', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: false },
  { id: 'l6', name: 'NICK COTTER', role: 'LEAD', category: 'LEADS', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c12', name: 'TRENT WHITE', role: 'CREW', category: 'CREW', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 'c1', name: 'MELVIN SAYLES', role: 'CREW', category: 'CREW', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 'c2', name: 'MARIA VARGAS', role: 'CREW', category: 'CREW', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: true },
  { id: 'c3', name: 'JOEJOE JACKSON', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c4', name: 'AARON REFF', role: 'CREW', category: 'CREW', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: false },
  { id: 'c5', name: 'ABIGAIL DIAZ', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c6', name: 'WILL FRENCH', role: 'CREW', category: 'CREW', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 'c7', name: 'ISAIAH NATERAS', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c8', name: 'BRYAN BRUNNER', role: 'CREW', category: 'CREW', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: true },
  { id: 'c9', name: 'CADEN CARTER', role: 'CREW', category: 'CREW', shift: 'CALL-IN', callTime: 'CALL-IN OUT TODAY', isOnFloor: false, isCallInOut: true, callInReason: 'CALLED OUT SICK' },
  { id: 'c10', name: 'MARCUS KUHN', role: 'CREW', category: 'CREW', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: false },
  { id: 'c11', name: 'DARION DAVIS', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c13', name: 'DILLON KEMPF', role: 'CREW', category: 'CREW', shift: 'OFF', callTime: 'OFF TODAY', isOnFloor: false },
  { id: 'c14', name: 'JULIO SEPULVEDA', role: 'CREW', category: 'CREW', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 'c15', name: 'LEONARD DILLARD', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c16', name: 'CHRIS BLANKENSHIP', role: 'CREW', category: 'CREW', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
  { id: 'c17', name: 'JON GUEVARA', role: 'CREW', category: 'CREW', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: false },
  { id: 's1', name: 'ANTHONY MARTINEZ', role: 'RIGGER', category: 'SPECIALTY', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 's2', name: 'COLIN SERKOWSKI (CS)', role: 'MANAGEMENT', category: 'SPECIALTY', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: true },
  { id: 's3', name: 'GREG (FURNITURE LEAD)', role: 'MANAGEMENT', category: 'SPECIALTY', shift: 'MID', callTime: '11:00 AM - 7:00 PM', isOnFloor: true },
  { id: 's4', name: 'BM (FOREMAN)', role: 'MANAGEMENT', category: 'SPECIALTY', shift: 'AM', callTime: '3:30 AM - 12:00 PM', isOnFloor: true },
  { id: 's5', name: 'AA (ELECTRICAL)', role: 'MANAGEMENT', category: 'SPECIALTY', shift: 'EVENT', callTime: '5:00 PM - 12:30 AM', isOnFloor: false },
];

function backfillRoster(stored: CrewMember[]): CrewMember[] {
  const initialMap = new Map(INITIAL_ROSTER.map(m => [m.id, m]));
  return stored.map(m => {
    const base = initialMap.get(m.id);
    return {
      ...m,
      callTime: m.callTime || base?.callTime || DEFAULT_CALL_TIMES[m.shift] || '3:30 AM - 12:00 PM',
    };
  });
}

const INITIAL_PRESETS: PresetTemplate[] = [
  {
    id: 'p-star-b44',
    title: 'STAR ROOM SPEC: B44 / JANE (CONCERT)',
    category: 'STAR & LOCKER ROOMS',
    level: 'EVENT LEVEL',
    dept: 'ARENA OPS',
    roomTag: 'ROOM B44 (JANE)',
    defaultTargetShift: 'MID',
    items: [
      { text: 'SET P&D + (1) 6FT TABLE + TABLE LINEN + (2) FOLDING CHAIRS + EXTENSION CORD + POWER STRIP', dept: 'ARENA OPS' },
      { text: 'STAGE LOVESEAT / LOUNGE CHAIR + FLOOR LAMP', dept: 'GREG / FURNITURE' },
      { text: 'STRIKE OFFICE SIZE TRASH CAN (CANCELED PER CONCERT STAFF)', dept: 'ARENA OPS', cancelled: true },
    ]
  },
  {
    id: 'p-locker-reset',
    title: 'LOCKER ROOMS & STAR 1-6 STRIKE / TSO',
    category: 'STAR & LOCKER ROOMS',
    level: 'EVENT LEVEL',
    dept: 'ARENA OPS',
    roomTag: 'BOH LOCKER CORRIDOR',
    defaultTargetShift: 'AM',
    items: [
      { text: 'LEAVE SILVER LR & INTERVIEW B AS-IS (SET FOR TSO)', dept: 'ARENA OPS' },
      { text: 'STRIKE (3) 8FT TABLES OUTSIDE VISITOR LR -> STORE IN NEARBY PRE-CAST', dept: 'ARENA OPS' },
      { text: 'STRIKE (1) 8FT & (1) 6FT TABLE + 2 CHAIRS IN VISITOR LR & AUX OFFICE', dept: 'ARENA OPS' },
      { text: 'STRIKE COUCH IN STAR 1 -> STORE IN BLACK LR CLOSET', dept: 'GREG / FURNITURE' },
      { text: 'REMOVE ALL CONCERT CHAIRS FROM STAR 2, 3, 4, 5 & 6', dept: 'ARENA OPS' },
      { text: 'REMOVE (2) BIKES IN OFFICIALS LR -> STORE IN VISITING WEIGHT ROOM', dept: 'ARENA OPS' },
      { text: 'STRIKE (2) 8FT TABLES IN BLACK LR OFFICE -> LEAN IN BLACK LR CLOSET & CLOSE CURTAIN', dept: 'ARENA OPS' },
      { text: 'REMOVE WELLNESS ROOM FURNITURE -> CLUMP IN FAMILY ROOM', dept: 'GREG / FURNITURE' },
      { text: 'STRIKE INTERVIEW A: (3) STAGE DECKS TO BALL BOYS RM, BACKDROP BEHIND DRAPE, CUPS/SKIRT TO CONCERT RM', dept: 'ARENA OPS' },
    ]
  },
  {
    id: 'p-court-strike',
    title: 'POST-GAME COURT & MARSHALING STRIKE',
    category: 'GAMEDAY / BOWL',
    level: 'EVENT LEVEL',
    dept: 'ARENA OPS',
    roomTag: 'BOWL / MARSHALING',
    defaultTargetShift: 'EVENT',
    items: [
      { text: 'REMOVE ALL STRAPS & (2) 8FT BROADCAST TABLES BEHIND SCORERS -> BEHIND COURTSIDE CLUB VINYL', dept: 'ARENA OPS' },
      { text: 'REMOVE TABLE EXTENDER (WITH MIC) & ALL (4) BENCH SLIM JIMS -> TO CONCERT ROOM', dept: 'ARENA OPS' },
      { text: 'REMOVE (6) STANCHIONS WEST GOAL + (5) AT 115 SLASH + (3) WEST TUNNEL -> TO ICE ROOM', dept: 'ARENA OPS' },
      { text: 'REMOVE SILVER HI-TOP & HI-CHAIR IN WEST TUNNEL -> TAKE TO UNDER 111', dept: 'GREG / FURNITURE' },
      { text: 'TAKE RENTED TABLES & CHAIRS UNDER 115 -> TO GREG\'S FURNITURE AREA', dept: 'GREG / FURNITURE' },
      { text: 'STRIKE (3) COVERED BIKE RACKS IN MARSHALING ONTO CART UNDER 111', dept: 'ARENA OPS' },
      { text: 'FLIP 125 MEDIA TABLE & 128 CAMERA SLASH TO CONCERT MODE (INSTALL BOWL SEATS)', dept: 'ARENA OPS' },
    ]
  },
  {
    id: 'p-fanzone-balcony',
    title: 'HEB FAN ZONE (SEC 220) & BALCONY STANCHIONS',
    category: 'FAN ZONE & BALCONY',
    level: 'BALCONY',
    dept: 'ARENA OPS',
    roomTag: 'SEC 220 / BALCONY',
    defaultTargetShift: 'MID',
    items: [
      { text: 'STRIKE ALL ROUND TABLES/CHAIRS & RESET HEB FAN ZONE (CARTS IN NEARBY VOMS)', dept: 'ARENA OPS' },
      { text: 'PLACE (6) SILVER RECTANGULAR TABLES UNDERNEATH TVS (3 EACH SIDE) WITH RED STOOLS — KEEP CENTER CLEAR FOR VENDOR', dept: 'ARENA OPS' },
      { text: 'STORE (10) EXTRA RED STOOLS AT SEC. 220 IN SEC. 213 VESTIBULE CLOSET (USE LEAD KEYS)', dept: 'ARENA OPS' },
      { text: 'SHIFT 4-5 STANCHIONS AT 209 & 223 TO 211 & 219 SO NW/SE ELEVATORS STAY ACCESSIBLE', dept: 'ARENA OPS' },
    ]
  },
  {
    id: 'p-ada-checks',
    title: 'PRE-DOORS ADA SEATING LOCK & CHALK CHECK',
    category: 'ADA & CONCERT',
    level: 'PLAZA',
    dept: 'ARENA OPS',
    roomTag: 'BOWL ADA ZONES',
    defaultTargetShift: 'AM',
    items: [
      { text: 'ADA CHECK: SEC. 206 & 210 ROWS 3-6 LOCKED & CHALKED 4-18', dept: 'ARENA OPS' },
      { text: 'ADA CHECK: SEC. 107 ROWS 26-27 LOCKED & CHALKED 1-15', dept: 'ARENA OPS' },
      { text: 'ADA CHECK: SEC. 122 ROWS 29-30 LOCKED & CHALKED 1-20 (OR 1-21)', dept: 'ARENA OPS' },
    ]
  }
];

const INITIAL_AUDIT: AuditEntry[] = [
  { id: 'a1', operator: 'MARIA VARGAS', shift: 'MID', action: 'SWISHED', target: 'ADA CHECK: SEC. 107 & 122', timestamp: '6:12 PM' },
  { id: 'a2', operator: 'TRENT WHITE', shift: 'AM', action: 'CLAIMED', target: 'ROOM B44 (JANE) CONCERT SET', timestamp: '5:18 PM' },
  { id: 'a3', operator: 'COLIN SERKOWSKI (CS)', shift: 'MID', action: 'STRUCK', target: 'B44 OFFICE TRASH CAN', timestamp: '5:15 PM' },
];

const INITIAL_FLOOR_MESSAGES: FloorMessage[] = [
  { id: 'm1', sender: 'COLIN SERKOWSKI (CS)', role: 'MANAGEMENT', shift: 'MID', text: "Michael's keys are on his desk. Check ADAs in 107, 122, 206 & 210 before doors.", timestamp: '6:05 PM', isLead: true },
  { id: 'm2', sender: 'MARIA VARGAS', role: 'CREW', shift: 'MID', text: 'Sections 122 and 107 are locked and chalked.', timestamp: '6:12 PM' },
  { id: 'm3', sender: 'TRENT WHITE', role: 'CREW', shift: 'AM', text: 'On my way to B44 (Jane) with P&D and 6ft table.', timestamp: '6:18 PM' },
];

const INITIAL_EVENTS: Record<string, CalendarEvent> = {
  '2026-11-12': {
    id: 'e12', dateKey: '2026-11-12', title: 'SAN ANTONIO SPURS GAMEDAY / CONCERT FLIP', opponent: 'SAS',
    config: 'CUP COURT', isHome: true, time: '7:30 PM', resultOrTime: 'LIVE SHIFT',
    leads: 'CS: 11a-7p | Michael V. 3:30a-12p | Trenton S. 2p-EOC',
    tasks: [
      { id: 't12-1', level: 'EVENT LEVEL', text: 'SET P&D + (1) 6FT TABLE + TABLE LINEN + (2) FOLDING CHAIRS + POWER STRIP', assignedTo: 'TRENT WHITE', assignedShift: 'AM', targetShiftBlock: 'AM', status: 'claimed', time: '5:15 PM', dept: 'ARENA OPS', roomTag: 'ROOM B44 (JANE)' },
      { id: 't12-2', level: 'EVENT LEVEL', text: 'STRIKE COUCH IN STAR 1 -> STORE IN BLACK LR CLOSET', assignedTo: null, targetShiftBlock: 'MID', status: 'open', time: '5:30 PM', dept: 'GREG / FURNITURE', roomTag: 'STAR 1' },
      { id: 't12-3', level: 'EVENT LEVEL', text: 'STRIKE TRASH CAN (CANCELED PER CONCERT STAFF)', assignedTo: null, status: 'cancelled', time: '5:15 PM', dept: 'ARENA OPS', roomTag: 'ROOM B44 (JANE)', modNote: 'STRUCK BY MGMT • CS OVERRIDE' },
      { id: 't12-4', level: 'EVENT LEVEL', text: 'FLIP 125 MEDIA TABLE & 128 CAMERA SLASH TO CONCERT MODE (INSTALL BOWL SEATS)', assignedTo: null, targetShiftBlock: 'EVENT', status: 'open', time: '5:45 PM', dept: 'ARENA OPS', roomTag: 'SEC 125/128' },
      { id: 't12-5', level: 'CHARTER', text: 'VERIFY SADDLES & SPURS EAST/WEST ENTRANCE STANCHIONS & SIGNAGE', assignedTo: null, targetShiftBlock: 'MID', status: 'open', time: '6:00 PM', dept: 'ARENA OPS', roomTag: 'CHARTER' },
      { id: 't12-6', level: 'PLAZA', text: 'ADA CHECK: SEC. 107 (ROWS 26-27) & SEC. 122 (ROWS 29-30) LOCKED & CHALKED', assignedTo: 'MARIA VARGAS', assignedShift: 'MID', targetShiftBlock: 'MID', status: 'completed', time: '6:10 PM', dept: 'ARENA OPS', roomTag: 'PLAZA ADA' },
      { id: 't12-7', level: 'TERRACE', text: 'CLEAR TERRACE RECYCLING BINS PRIOR TO VIP WALKTHROUGH', assignedTo: null, targetShiftBlock: 'EVENT', status: 'open', time: '6:00 PM', dept: 'ARENA OPS', roomTag: 'TERRACE' },
      { id: 't12-8', level: 'BALCONY', text: 'PLACE (6) SILVER RECTANGULAR TABLES UNDER SEC. 220 TVS WITH RED STOOLS (CENTER CLEAR FOR VENDOR)', assignedTo: null, targetShiftBlock: 'AM', status: 'open', time: '6:25 PM', dept: 'ARENA OPS', roomTag: 'HEB FAN ZONE' },
      { id: 't12-9', level: 'HOT SHEET', text: 'MOVE SILVER GATES ON WHEELS FROM NW EVENT LEVEL FREIGHT ELEVATOR TO SE MECHANICAL LEVEL', assignedTo: null, targetShiftBlock: 'MID', status: 'open', time: '6:40 PM', dept: 'ARENA OPS', roomTag: 'SE ELEVATOR', modNote: 'UPPER MGMT PRIORITY' },
    ]
  },
  '2026-11-19': {
    id: 'e19', dateKey: '2026-11-19', title: 'WEEK 2 DRAFT: SPURS HOME / BOWL CONVERSION', opponent: 'DEN',
    config: 'CLASSIC COURT', isHome: true, time: '7:00 PM', resultOrTime: 'DRAFT CALLS',
    leads: 'CS: 11a-7p | Trenton S. 2p-EOC | David R. 4p-EOC',
    tasks: [
      { id: 't19-1', level: 'EVENT LEVEL', text: 'CLASSIC COURT INSTALL + STANCHION PERIMETER CHECK (WEST TUNNEL & 115 SLASH)', assignedTo: null, status: 'open', time: '2:00 PM', dept: 'ARENA OPS', roomTag: 'BOWL' },
      { id: 't19-2', level: 'PLAZA', text: 'ADA SEATING LOCK & CHALK CHECK (SEC 107 & 122)', assignedTo: null, status: 'open', time: '4:30 PM', dept: 'ARENA OPS', roomTag: 'PLAZA ADA' },
    ]
  }
};

const INITIAL_WEEK_STATUS: Record<string, ScheduleWeekStatus> = {
  '2026-11-12': 'WEEK 1: FINAL SCHEDULE',
  '2026-11-19': 'WEEK 2: DRAFT SCHEDULE',
};

const INITIAL_SHIFT_OVERRIDES: Record<string, Record<string, DateScheduleAssignment>> = {
  '2026-11-12': {
    c9: {
      shift: 'CALL-IN',
      callTime: 'CALL-IN OUT (NO CADEN TODAY)',
      isCallInOut: true,
      callInReason: 'CALLED OUT SICK'
    },
  },
  '2026-11-19': {
    c12: { shift: 'MID', callTime: '11:00 AM - 7:00 PM' },
    c2: { shift: 'EVENT', callTime: '5:00 PM - 12:30 AM' },
    c13: { shift: 'AM', callTime: '3:30 AM - 12:00 PM' },
    c9: { shift: 'OFF', callTime: 'OFF TODAY' },
  }
};

const MONTH_NAMES = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
];

// 3D Spurs Silver, Obsidian Black & Crisp White Crest Medallion
function TexasSpursHeaderLogo({ sizeClass = 'w-11 h-11' }: { sizeClass?: string }) {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `spurs-bg-${uid}`;
  const silverGradId = `spurs-silver-${uid}`;
  const silverDarkId = `spurs-silver-dark-${uid}`;
  const rimGradId = `spurs-rim-${uid}`;
  const flareGradId = `spurs-flare-${uid}`;
  const clipId = `spurs-clip-${uid}`;

  return (
    <svg
      viewBox="0 0 120 120"
      className={`${sizeClass} drop-shadow-[0_6px_18px_rgba(0,0,0,0.92)] flex-shrink-0`}
      aria-label="San Antonio Spurs Silver & Black Crest"
    >
      <defs>
        <radialGradient id={bgGradId} cx="48%" cy="42%" r="62%">
          <stop offset="0%" stopColor="#20252E" />
          <stop offset="50%" stopColor="#0B0D12" />
          <stop offset="100%" stopColor="#020304" />
        </radialGradient>
        <linearGradient id={silverGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="28%" stopColor="#E2E8F0" />
          <stop offset="60%" stopColor="#C4CED4" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
        <linearGradient id={silverDarkId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="55%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
        <linearGradient id={rimGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="45%" stopColor="#C4CED4" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
        <radialGradient id={flareGradId} cx="28%" cy="24%" r="38%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
          <stop offset="45%" stopColor="#C4CED4" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <clipPath id={clipId}>
          <rect x="4" y="4" width="112" height="112" rx="26" />
        </clipPath>
      </defs>

      {/* Rounded-Square Obsidian & Chrome Silver Showcase Frame */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="4" y="4" width="112" height="112" rx="26" fill={`url(#${bgGradId})`} />
        <rect x="4" y="4" width="112" height="112" rx="26" fill={`url(#${flareGradId})`} />
        {/* Subtle Silver Floor Pool */}
        <ellipse cx="60" cy="105" rx="34" ry="8" fill="#C4CED4" fillOpacity="0.22" />
      </g>

      {/* Chrome Silver Rounded-Square Bevel Rim */}
      <rect
        x="4.5"
        y="4.5"
        width="111"
        height="111"
        rx="26"
        fill="none"
        stroke={`url(#${rimGradId})`}
        strokeWidth="2.8"
      />

      {/* Sculpted Shadow Beneath Texas Emblem */}
      <path
        d="M47,20 L66,20 L66,42 L95,45 L101,58 L96,72 L77,85 L66,101 L55,103 L47,85 L32,79 L21,85 L15,69 L31,56 L47,56 Z"
        fill="#000000"
        fillOpacity="0.78"
        transform="translate(2, 3)"
      />

      {/* Crisp White Texas Body with Obsidian Black Outer Bevel */}
      <path
        d="M47,20 L66,20 L66,42 L95,45 L101,58 L96,72 L77,85 L66,101 L55,103 L47,85 L32,79 L21,85 L15,69 L31,56 L47,56 Z"
        fill={`url(#${silverDarkId})`}
        stroke="#09090B"
        strokeWidth="2.6"
      />

      {/* Raised Obsidian Black Bevel + Brushed Chrome Silver U-Spur Crest */}
      <path
        d="M53,31 L61,31 L58.5,51.5 L70.5,51.5 L74.5,31 L82.5,31 L77,61.5 L60.5,61.5 L53,81 L46,81 L52,61.5 L44,61.5 Z"
        fill="#09090B"
        stroke="#09090B"
        strokeWidth="2.4"
      />
      <path
        d="M54.2,32.5 L59.8,32.5 L57.4,52.8 L71.6,52.8 L75.6,32.5 L81.2,32.5 L75.9,60.3 L59.4,60.3 L52.2,79.5 L47.5,79.5 L53.4,60.3 L45.6,60.3 Z"
        fill={`url(#${silverGradId})`}
      />

      {/* Faceted Chrome Silver Star Rowel + Obsidian Hub */}
      <circle cx="49" cy="83" r="6.8" fill={`url(#${silverGradId})`} stroke="#09090B" strokeWidth="2.2" />
      <circle cx="49" cy="83" r="2.6" fill="#09090B" />

      {/* Top-Left Specular Studio Star Glint */}
      <path
        d="M22,15 L23.4,19.6 L28,21 L23.4,22.4 L22,27 L20.6,22.4 L16,21 L20.6,19.6 Z"
        fill="#FFFFFF"
        fillOpacity="0.95"
      />
    </svg>
  );
}

// Floating Peripheral Basketball Spheres (Crisp Borderless Circular Crops — Zero Overlap or Square Boxes)
function SpursBasketballPeripheralPics({
  variant = 'CREST',
}: {
  variant?: 'CREST' | 'TROPHY';
}) {
  const pics =
    variant === 'CREST'
      ? [
          {
            src: '/assets/aistudio/IMG_4273_f5617617.jpeg',
            alt: 'Spurs Arena Basketball',
            pos: 'top-[14%] left-4 sm:left-8',
            size: 'w-10 h-10 sm:w-12 sm:h-12',
            floatClass: 'animate-golden-float',
          },
          {
            src: '/assets/aistudio/IMG_4273_f5617617.jpeg',
            alt: 'Spurs Championship Basketball',
            pos: 'top-[15%] right-4 sm:right-8',
            size: 'w-10 h-10 sm:w-12 sm:h-12',
            floatClass: 'animate-golden-float-reverse',
          },
        ]
      : [
          {
            src: '/assets/aistudio/IMG_4273_f5617617.jpeg',
            alt: 'Spurs Court Basketball',
            pos: 'bottom-[21%] left-4 sm:left-8',
            size: 'w-10 h-10 sm:w-12 sm:h-12',
            floatClass: 'animate-golden-float',
          },
          {
            src: '/assets/aistudio/IMG_4273_f5617617.jpeg',
            alt: 'Spurs Hardwood Basketball',
            pos: 'bottom-[21%] right-4 sm:right-8',
            size: 'w-10 h-10 sm:w-12 sm:h-12',
            floatClass: 'animate-golden-float-reverse',
          },
        ];

  return (
    <div className="absolute inset-0 z-[4] pointer-events-none overflow-hidden">
      {pics.map((pic, i) => (
        <div
          key={`${pic.alt}-${i}`}
          className={`absolute ${pic.pos} ${pic.size} ${pic.floatClass} rounded-full overflow-hidden opacity-90 shadow-[0_10px_24px_rgba(0,0,0,0.95)]`}
        >
          <img
            src={pic.src}
            alt={pic.alt}
            className="w-full h-full object-cover scale-[1.82] contrast-125 brightness-95"
          />
          <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_26%,rgba(255,255,255,0.2)_0%,transparent_44%,rgba(0,0,0,0.52)_100%)]" />
        </div>
      ))}
    </div>
  );
}

// Reusable Management Live Audit Feed Banner (Firestore-Sync Structured)
function ManagementLiveFeedBanner({
  auditLog,
  compact = false,
}: {
  auditLog: AuditEntry[];
  compact?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-[#0A0C10] border border-[#C4CED4]/35 p-3.5 shadow-lg">
      <div className="flex justify-between items-center mb-2">
        <span className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
          <Activity size={14} className="text-[#00B2A9]" /> MANAGEMENT LIVE FEED / AUDIT LOG
        </span>
        <span className="text-[9px] font-mono font-bold text-[#C4CED4] uppercase whitespace-nowrap">
          CREW &amp; LEAD SYNC
        </span>
      </div>

      <div className={`space-y-1.5 overflow-y-auto pr-1 ${compact ? 'max-h-24' : 'max-h-32'}`}>
        {auditLog.map(entry => (
          <div
            key={entry.id}
            className="flex items-center justify-between text-[11px] bg-black/55 px-2.5 py-1.5 rounded-lg border border-white/10"
          >
            <div className="truncate pr-2">
              <span className="font-black text-white">{entry.operator}</span>{' '}
              <span className={`font-black ${
                entry.action === 'SWISHED'
                  ? 'text-[#00B2A9]'
                  : entry.action === 'STRUCK' || entry.action === 'CLANKED' || entry.action === 'UPDATED CALL-IN'
                  ? 'text-[#EF426F]'
                  : 'text-[#FFCD00]'
              }`}>
                {entry.action}
              </span>{' '}
              <span className="text-[#A1A1AA] font-bold">{entry.target}</span>
            </div>
            <span className="text-[9px] font-mono text-[#71717A] flex-shrink-0">{entry.timestamp}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SpursOpsPulseMaster() {
  // --- 2-STAGE WELCOME FLOW (VAULT TRIGGER -> ROTY TROPHY REVEAL -> CARDS -> APP) ---
  const [appStage, setAppStage] = useState<'VAULT_TRIGGER' | 'TROPHY_REVEAL' | 'ROSTER_CARDS' | 'ACTIVE_APP'>('VAULT_TRIGGER');
  const [activeHub, setActiveHub] = useState<'HOME' | 'SCHEDULE' | 'TASKS' | 'ROSTER'>('TASKS');
  const [appTheme, setAppTheme] = useState<ArenaThemeMode>('SPURS_SILVER');

  // --- ARENA MUSIC & SOUND SYNTH STATE ---
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [musicTrack, setMusicTrack] = useState<MusicTrackMode>('OFF');
  const musicAudioCtxRef = useRef<AudioContext | null>(null);
  const musicTimerRef = useRef<number | null>(null);

  // --- OPERATOR & STAGGERED SHIFT STATE ---
  const [activeRoster, setActiveRoster] = useState<CrewMember[]>(() =>
    backfillRoster(readStored(STORAGE_KEYS.ROSTER, INITIAL_ROSTER))
  );
  const [currentUserId, setCurrentUserId] = useState<string>('c12'); // Trent White
  const [selectedLoginShift, setSelectedLoginShift] = useState<CheckInShift>('AM');
  const [clockTick, setClockTick] = useState<number>(0);

  // --- ROLE-BASED MANAGER ACCESS (LEADS & MANAGEMENT ONLY + PIN OVERRIDE) ---
  const [adminOverrideUnlocked, setAdminOverrideUnlocked] = useState<boolean>(false);
  const [showAdminPinModal, setShowAdminPinModal] = useState<boolean>(false);
  const [adminPinInput, setAdminPinInput] = useState<string>('');
  const [pendingManagerModal, setPendingManagerModal] = useState<'SCHEDULE_EDITOR' | 'DISPATCH' | 'SUB' | null>(null);

  // --- 2-WEEK SCHEDULE (WEEK 1 FINAL / WEEK 2 DRAFT) & PER-DATE SHIFT OVERRIDES ---
  const [weekStatusMap, setWeekStatusMap] = useState<Record<string, ScheduleWeekStatus>>(() =>
    readStored(STORAGE_KEYS.WEEK_STATUS, INITIAL_WEEK_STATUS)
  );
  const [dateScheduleOverrides, setDateScheduleOverrides] = useState<Record<string, Record<string, DateScheduleAssignment>>>(() =>
    readStored(STORAGE_KEYS.SHIFT_OVERRIDES, INITIAL_SHIFT_OVERRIDES)
  );
  const [showScheduleEditorModal, setShowScheduleEditorModal] = useState<boolean>(false);
  const [scheduleBulkPaste, setScheduleBulkPaste] = useState<string>('');
  const [scheduleSearchFilter, setScheduleSearchFilter] = useState<string>('');
  const [leadsDraftInput, setLeadsDraftInput] = useState<string>('');

  // --- CALL-IN EDIT MODAL STATE (MANAGERS ONLY) ---
  const [editingCallInMember, setEditingCallInMember] = useState<CrewMember | null>(null);
  const [editCallInReason, setEditCallInReason] = useState<string>('CALLED OUT SICK');
  const [editCallInSubName, setEditCallInSubName] = useState<string>('');
  const [editCallInStatus, setEditCallInStatus] = useState<'CALL-IN' | 'LATE' | 'RESTORE_AM' | 'RESTORE_MID' | 'RESTORE_EVENT'>('CALL-IN');

  // --- LIVE MANAGEMENT AUDIT FEED, FLOOR COMMS & ASSIGNMENT NOTIFICATIONS ---
  const [auditLog, setAuditLog] = useState<AuditEntry[]>(() => readStored(STORAGE_KEYS.AUDIT, INITIAL_AUDIT));
  const [showCommsDrawer, setShowCommsDrawer] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>('');
  const [floorMessages, setFloorMessages] = useState<FloorMessage[]>(() => readStored(STORAGE_KEYS.COMMS, INITIAL_FLOOR_MESSAGES));
  const [userNotifications, setUserNotifications] = useState<AssignmentNotification[]>(() =>
    normalizeNotifications(readStored<LegacyNotification[]>(STORAGE_KEYS.NOTIFS, []))
  );
  const [activeToastNotif, setActiveToastNotif] = useState<AssignmentNotification | null>(null);
  const [showNotifDrawer, setShowNotifDrawer] = useState<boolean>(false);

  // --- HORIZONTAL SLIDING CARD DECK & CHECK-IN SEARCH STATE ---
  const [cardOffset, setCardOffset] = useState<number>(6);
  const [isDraggingCard, setIsDraggingCard] = useState<boolean>(false);
  const [rosterSearchQuery, setRosterSearchQuery] = useState<string>('');
  const dragStartXRef = useRef<number | null>(null);
  const dragBaseOffsetRef = useRef<number>(6);

  // --- SCHEDULE & FLOOR STATE ---
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(11);
  const [selectedDay, setSelectedDay] = useState<number>(12);
  const [selectedLevel, setSelectedLevel] = useState<ArenaLevel>('EVENT LEVEL');
  const [deptFilter, setDeptFilter] = useState<'ALL' | DeptOwner>('ALL');
  const [shiftTaskFilter, setShiftTaskFilter] = useState<'ALL' | 'MY_SHIFT' | CheckInShift>('ALL');

  // --- PRESET LIBRARY & EVENTS DATABASE ---
  const [presets, setPresets] = useState<PresetTemplate[]>(() => readStored(STORAGE_KEYS.PRESETS, INITIAL_PRESETS));
  const [dispatchTab, setDispatchTab] = useState<'PRESETS' | 'CUSTOM_TEXT' | 'NEW_PRESET'>('PRESETS');
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('ALL');
  const [eventsDatabase, setEventsDatabase] = useState<Record<string, CalendarEvent>>(() => readStored(STORAGE_KEYS.EVENTS, INITIAL_EVENTS));

  // Persist operational state locally (structured for Firestore sync upgrade)
  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.ROSTER, JSON.stringify(activeRoster)); } catch {}
  }, [activeRoster]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(eventsDatabase)); } catch {}
  }, [eventsDatabase]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.PRESETS, JSON.stringify(presets)); } catch {}
  }, [presets]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.AUDIT, JSON.stringify(auditLog)); } catch {}
  }, [auditLog]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.COMMS, JSON.stringify(floorMessages)); } catch {}
  }, [floorMessages]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.WEEK_STATUS, JSON.stringify(weekStatusMap)); } catch {}
  }, [weekStatusMap]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.SHIFT_OVERRIDES, JSON.stringify(dateScheduleOverrides)); } catch {}
  }, [dateScheduleOverrides]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEYS.NOTIFS, JSON.stringify(userNotifications)); } catch {}
  }, [userNotifications]);

  // --- REFS ---
  const vaultThreeRef = useRef<HTMLDivElement | null>(null);
  const trophyThreeRef = useRef<HTMLDivElement | null>(null);
  const hoopThreeRef = useRef<HTMLDivElement | null>(null);
  const vortexCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeAmbientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shotTriggerRef = useRef<((type: 'swish' | 'brick') => void) | null>(null);

  const activeDateKey = `${selectedYear}-${selectedMonth}-${selectedDay}`;
  const getWeekStatusForDate = (dateKey: string, dayNum: number): ScheduleWeekStatus =>
    weekStatusMap[dateKey] || (dayNum >= 16 ? 'WEEK 2: DRAFT SCHEDULE' : 'WEEK 1: FINAL SCHEDULE');
  const activeWeekStatus: ScheduleWeekStatus = getWeekStatusForDate(activeDateKey, selectedDay);

  const dayScheduleOverrides = dateScheduleOverrides[activeDateKey] || {};
  const effectiveRoster: CrewMember[] = activeRoster.map(member => {
    const ov = dayScheduleOverrides[member.id];
    if (!ov) return member;
    return {
      ...member,
      shift: ov.shift,
      callTime: ov.callTime,
      isCallInOut: ov.isCallInOut ?? ov.shift === 'CALL-IN',
      callInReason: ov.callInReason,
      replacedBy: ov.replacedBy,
      isOnFloor: ov.isCallInOut || ov.shift === 'OFF' || ov.shift === 'CALL-IN' ? false : member.isOnFloor
    };
  });

  const currentUser = effectiveRoster.find(m => m.id === currentUserId) || effectiveRoster[0];
  const isManager = currentUser.role === 'LEAD' || currentUser.role === 'MANAGEMENT' || adminOverrideUnlocked;
  const isFiesta = appTheme === 'FIESTA_CLASSIC';
  const onFloorSquad = effectiveRoster.filter(m => m.isOnFloor && !m.isCallInOut && m.shift !== 'OFF');
  const myNotifications = userNotifications.filter(
    n => n.targetUserId === currentUserId || (n.targetShift && n.targetShift === currentUser.shift)
  );
  const unreadNotifCount = myNotifications.filter(n => !n.readByUserIds.includes(currentUserId)).length;

  const normalizedRosterQuery = rosterSearchQuery.trim().toLowerCase();
  const filteredRoster = normalizedRosterQuery
    ? effectiveRoster.filter(member =>
        member.name.toLowerCase().includes(normalizedRosterQuery) ||
        member.role.toLowerCase().includes(normalizedRosterQuery) ||
        member.category.toLowerCase().includes(normalizedRosterQuery) ||
        member.shift.toLowerCase().includes(normalizedRosterQuery) ||
        member.callTime.toLowerCase().includes(normalizedRosterQuery)
      )
    : effectiveRoster;

  // Sync login shift pill whenever active date or selected user changes
  useEffect(() => {
    if (currentUser && (currentUser.shift === 'AM' || currentUser.shift === 'MID' || currentUser.shift === 'EVENT')) {
      setSelectedLoginShift(currentUser.shift);
    }
  }, [activeDateKey, currentUser?.id, currentUser?.shift]);

  // Real-Time Shift End Countdown Clock (Ticks every 1s)
  useEffect(() => {
    if (appStage !== 'ACTIVE_APP') return;
    const interval = setInterval(() => {
      setClockTick(t => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [appStage]);

  const shiftCountdown = computeShiftCountdown(currentUser.shift, currentUser.callTime);
  const shotClockSeconds = 24 - (clockTick % 24);
  void clockTick;

  // --- MODALS & EDIT STATES ---
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);
  const [showAddEventModal, setShowAddEventModal] = useState<boolean>(false);
  const [briefTextInput, setBriefTextInput] = useState<string>('');
  const [targetUploadLevel, setTargetUploadLevel] = useState<ArenaLevel>('EVENT LEVEL');
  const [targetUploadDept, setTargetUploadDept] = useState<DeptOwner>('ARENA OPS');
  const [targetUploadShift, setTargetUploadShift] = useState<'ALL' | CheckInShift>('ALL');
  const [targetRoomTag, setTargetRoomTag] = useState<string>('');
  const [uploadSelectedDay, setUploadSelectedDay] = useState<number>(12);
  const [uploadSelectedMonth, setUploadSelectedMonth] = useState<number>(11);
  const [uploadSelectedYear, setUploadSelectedYear] = useState<number>(2026);

  const [newPresetTitle, setNewPresetTitle] = useState<string>('');
  const [newPresetCategory, setNewPresetCategory] = useState<PresetTemplate['category']>('STAR & LOCKER ROOMS');
  const [newPresetLevel, setNewPresetLevel] = useState<ArenaLevel>('EVENT LEVEL');
  const [newPresetDept, setNewPresetDept] = useState<DeptOwner>('ARENA OPS');
  const [newPresetRoom, setNewPresetRoom] = useState<string>('');
  const [newPresetLines, setNewPresetLines] = useState<string>('');

  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTaskText, setEditTaskText] = useState<string>('');
  const [editTaskModNote, setEditTaskModNote] = useState<string>('');
  const [editTaskDept, setEditTaskDept] = useState<DeptOwner>('ARENA OPS');
  const [editTaskTargetShift, setEditTaskTargetShift] = useState<'NONE' | CheckInShift>('NONE');

  const [activeAssignTask, setActiveAssignTask] = useState<TaskItem | null>(null);
  const [showAssignModal, setShowAssignModal] = useState<boolean>(false);
  const [showSubModal, setShowSubModal] = useState<boolean>(false);
  const [newSubName, setNewSubName] = useState<string>('');
  const [newSubShift, setNewSubShift] = useState<CheckInShift>('MID');
  const [replacingMemberId, setReplacingMemberId] = useState<string>('');

  const [newEventTitle, setNewEventTitle] = useState<string>('');
  const [newEventConfig, setNewEventConfig] = useState<'CONCERT' | 'EXPO' | 'CLASSIC COURT' | 'CUP COURT' | 'RENTAL COURT'>('CUP COURT');
  const [newEventTime, setNewEventTime] = useState<string>('7:00 PM');
  const [newEventLeads, setNewEventLeads] = useState<string>('CS: 1p-EOC | Trenton S. 6a');

  const currentEvent: CalendarEvent = eventsDatabase[activeDateKey] || {
    id: `custom-${activeDateKey}`,
    dateKey: activeDateKey,
    title: 'FROST BANK CENTER OPERATIONS & CONVERSION',
    config: 'OFF',
    isHome: false,
    time: '7:00 AM - 3:30 PM',
    resultOrTime: '7:00 AM',
    leads: 'Foreman BM / Shift Lead',
    tasks: []
  };

  useEffect(() => {
    setLeadsDraftInput(currentEvent.leads);
  }, [activeDateKey, currentEvent.leads]);

  const dayTasks = currentEvent.tasks;
  const activeTasksOnly = dayTasks.filter(t => t.status !== 'cancelled');
  const totalCount = activeTasksOnly.length;
  const completedCount = activeTasksOnly.filter(t => t.status === 'completed').length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // --- ARENA HYPE SYNTH / BACKGROUND MUSIC LOOP ---
  useEffect(() => {
    if (musicTimerRef.current) {
      window.clearInterval(musicTimerRef.current);
      musicTimerRef.current = null;
    }
    if (!audioEnabled || musicTrack === 'OFF' || typeof window === 'undefined') return;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!musicAudioCtxRef.current) {
      musicAudioCtxRef.current = new AudioCtx();
    }
    const ctx = musicAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const warmupPattern = [110, 110, 130.81, 146.83, 110, 164.81, 146.83, 130.81];
    const crunchPattern = [146.83, 174.61, 196.0, 220.0, 196.0, 174.61, 220.0, 261.63];
    const seq = musicTrack === 'WARMUP' ? warmupPattern : crunchPattern;
    const tempoMs = musicTrack === 'WARMUP' ? 380 : 270;

    let step = 0;
    musicTimerRef.current = window.setInterval(() => {
      if (!audioEnabled) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = musicTrack === 'WARMUP' ? 'triangle' : 'sawtooth';
        const freq = seq[step % seq.length];
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.045, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + (tempoMs / 1000) * 0.85);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + (tempoMs / 1000) * 0.9);
        step++;
      } catch {}
    }, tempoMs);

    return () => {
      if (musicTimerRef.current) {
        window.clearInterval(musicTimerRef.current);
        musicTimerRef.current = null;
      }
    };
  }, [musicTrack, audioEnabled]);

  useEffect(() => {
    return () => {
      if (musicAudioCtxRef.current) {
        void musicAudioCtxRef.current.close().catch(() => {});
        musicAudioCtxRef.current = null;
      }
      if (audioRef.current) {
        void audioRef.current.close().catch(() => {});
        audioRef.current = null;
      }
    };
  }, []);

  const cycleArenaMusic = () => {
    setAudioEnabled(true);
    setMusicTrack(prev => (prev === 'OFF' ? 'WARMUP' : prev === 'WARMUP' ? 'CRUNCH_TIME' : 'OFF'));
    playSound('click');
  };

  // --- AUDIO ENGINE (INCLUDES DEDICATED TWO-TONE DISPATCH "DING") ---
  const audioRef = useRef<AudioContext | null>(null);
  const playSound = (type: 'thump' | 'click' | 'swish' | 'brick' | 'enter' | 'ding') => {
    if (!audioEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioRef.current) audioRef.current = new AudioCtx();
      const ctx = audioRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      if (type === 'ding') {
        const now = ctx.currentTime;
        [880, 1174.66].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.13);
          gain.gain.setValueAtTime(0.001, now + idx * 0.13);
          gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.13 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.13 + 0.42);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.13);
          osc.stop(now + idx * 0.13 + 0.45);
        });
        return;
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (type === 'swish' || type === 'enter') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.32);
      } else if (type === 'brick') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(135, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(45, ctx.currentTime + 0.24);
        gain.gain.setValueAtTime(0.32, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.26);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.26);
      } else {
        const freq = type === 'click' ? 260 : 95;
        const dur = type === 'click' ? 0.035 : 0.08;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(28, ctx.currentTime + dur);
        gain.gain.setValueAtTime(0.16, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + dur);
      }
    } catch {}
  };

  // Trigger Ding & Banner Automatically When Active User Has an Un-Dinged Personal or Shift Assignment
  useEffect(() => {
    if (appStage !== 'ACTIVE_APP') return;
    const pendingDing = userNotifications.find(
      n =>
        (n.targetUserId === currentUserId || (n.targetShift && n.targetShift === currentUser.shift)) &&
        !n.dingPlayedForUserIds.includes(currentUserId)
    );
    if (pendingDing) {
      playSound('ding');
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([80, 60, 120]);
      }
      setActiveToastNotif(pendingDing);
      setUserNotifications(prev =>
        prev.map(n =>
          n.id === pendingDing.id
            ? { ...n, dingPlayedForUserIds: [...n.dingPlayedForUserIds, currentUserId] }
            : n
        )
      );
      const timer = setTimeout(() => {
        setActiveToastNotif(prev => (prev?.id === pendingDing.id ? null : prev));
      }, 6500);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, currentUser.shift, appStage, userNotifications]);

  const logAudit = (action: string, target: string) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setAuditLog(prev => [
      {
        id: `aud-${Date.now()}`,
        operator: currentUser.name,
        shift: currentUser.shift,
        action,
        target,
        timestamp: timeStr
      },
      ...prev.slice(0, 14)
    ]);
  };

  // =========================================================================
  // PERSISTENT AMBIENT GOLD & SPURS DUST + SMOKE IN ACTIVE APP (THEME-AWARE)
  // =========================================================================
  useEffect(() => {
    if (appStage !== 'ACTIVE_APP') return;
    const canvas = activeAmbientCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const makeRadialSprite = (stops: Array<[number, string]>, sz = 64) => {
      const c = document.createElement('canvas');
      c.width = sz;
      c.height = sz;
      const gCtx = c.getContext('2d')!;
      const half = sz / 2;
      const grad = gCtx.createRadialGradient(half, half, 0, half, half, half);
      stops.forEach(([o, col]) => grad.addColorStop(o, col));
      gCtx.fillStyle = grad;
      gCtx.fillRect(0, 0, sz, sz);
      return c;
    };

    const silverOrbSprite = makeRadialSprite([
      [0, 'rgba(255, 255, 255, 0.96)'],
      [0.35, 'rgba(196, 206, 212, 0.6)'],
      [0.7, 'rgba(148, 163, 184, 0.16)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]);
    const smokeSprite = makeRadialSprite([
      [0, isFiesta ? 'rgba(0, 178, 169, 0.14)' : 'rgba(196, 206, 212, 0.16)'],
      [0.45, isFiesta ? 'rgba(239, 66, 111, 0.08)' : 'rgba(148, 163, 184, 0.08)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ], 128);

    const motes = Array.from({ length: 38 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vy: -0.18 - Math.random() * 0.3,
      vx: (Math.random() - 0.5) * 0.15,
      size: 5 + Math.random() * 11,
      phase: Math.random() * Math.PI * 2,
      idx: i
    }));

    const smokePuffs = Array.from({ length: 12 }, (_, i) => ({
      side: i % 2 === 0 ? -1 : 1,
      y: Math.random() * height,
      vy: -0.35 - Math.random() * 0.35,
      size: 75 + Math.random() * 80,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.18 + Math.random() * 0.2,
    }));

    const onResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    let t = 0;
    const renderDust = () => {
      ctx.clearRect(0, 0, width, height);
      t += 0.016;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      smokePuffs.forEach(p => {
        p.y += p.vy;
        if (p.y < -p.size) p.y = height + p.size * 0.5;
        const baseX = p.side < 0 ? 18 : width - 18;
        const swayX = Math.sin(p.y * 0.008 + t + p.phase) * 18 * -p.side;
        const fade = Math.sin(Math.max(0, Math.min(1, p.y / height)) * Math.PI);
        ctx.globalAlpha = p.alpha * fade;
        ctx.drawImage(smokeSprite, baseX + swayX - p.size / 2, p.y - p.size / 2, p.size, p.size);
      });
      ctx.restore();

      motes.forEach(m => {
        m.y += m.vy;
        m.x += m.vx + Math.sin(t + m.phase) * 0.08;
        if (m.y < -20) m.y = height + 20;
        if (m.x < -20) m.x = width + 20;
        if (m.x > width + 20) m.x = -20;

        const alpha = 0.25 + 0.55 * Math.abs(Math.sin(t * 2.1 + m.phase));
        if (isFiesta && m.idx % 3 !== 2) {
          ctx.fillStyle =
            m.idx % 3 === 0
              ? `rgba(0, 178, 169, ${alpha})`
              : `rgba(239, 66, 111, ${alpha})`;
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.size * 0.22, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.drawImage(silverOrbSprite, m.x - m.size / 2, m.y - m.size / 2, m.size, m.size);
          ctx.restore();
        }
      });

      animId = requestAnimationFrame(renderDust);
    };

    renderDust();
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
    };
  }, [appStage, isFiesta]);

  // =========================================================================
  // STAGE 1A: 3D SCULPTED SPURS SILVER, BLACK & WHITE CREST
  // =========================================================================
  useEffect(() => {
    if (appStage !== 'VAULT_TRIGGER' || !vaultThreeRef.current) return;
    const { cleanup } = mountVaultTriggerScene(vaultThreeRef.current);
    return cleanup;
  }, [appStage]);

  // =========================================================================
  // STAGE 1B: 5 LARRY O'BRIEN CHAMPIONSHIP TROPHIES + 48 SPURS BASKETBALLS
  // =========================================================================
  useEffect(() => {
    if (appStage !== 'TROPHY_REVEAL' || !trophyThreeRef.current) return;
    const { cleanup } = mountTrophyRevealScene(trophyThreeRef.current, () => {
      playSound('thump');
    });
    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appStage]);

  // =========================================================================
  // SPURS CHOREOGRAPHED ATMOSPHERE ENGINE (GOLDEN APPLE VIDEO CHOREOGRAPHY):
  // Multi-strand left/right curling smoke ribbons + 3.8s expanding energy halo
  // + radial smoke burst + diagonal light sweep + 4-point stars & bokeh dust
  // Colored uniformly in Spurs Silver, White, and subtle Fiesta Teal/Pink/Gold
  // =========================================================================
  useEffect(() => {
    if (appStage !== 'VAULT_TRIGGER' && appStage !== 'TROPHY_REVEAL' && appStage !== 'ROSTER_CARDS') return;

    const canvas = vortexCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const makeRadialSprite = (stops: Array<[number, string]>, size = 128) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const sCtx = c.getContext('2d')!;
      const half = size / 2;
      const g = sCtx.createRadialGradient(half, half, 0, half, half, half);
      stops.forEach(([o, col]) => g.addColorStop(o, col));
      sCtx.fillStyle = g;
      sCtx.fillRect(0, 0, size, size);
      return c;
    };

    const makeStarSprite = (coreColor: string, glowColor: string, size = 96) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const sCtx = c.getContext('2d')!;
      const half = size / 2;

      const glow = sCtx.createRadialGradient(half, half, 0, half, half, half);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      glow.addColorStop(0.24, glowColor);
      glow.addColorStop(0.58, 'rgba(196, 206, 212, 0.14)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      sCtx.fillStyle = glow;
      sCtx.fillRect(0, 0, size, size);

      sCtx.fillStyle = coreColor;
      sCtx.beginPath();
      sCtx.moveTo(half, half - half * 0.88);
      sCtx.quadraticCurveTo(half + 2.5, half - 2.5, half + half * 0.88, half);
      sCtx.quadraticCurveTo(half + 2.5, half + 2.5, half, half + half * 0.88);
      sCtx.quadraticCurveTo(half - 2.5, half + 2.5, half - half * 0.88, half);
      sCtx.quadraticCurveTo(half - 2.5, half - 2.5, half, half - half * 0.88);
      sCtx.closePath();
      sCtx.fill();
      return c;
    };

    const makeSmokePuffSprite = (innerColor: string, outerColor: string, size = 160) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const sCtx = c.getContext('2d')!;
      const blobs = [
        { x: 0.5, y: 0.5, r: 0.45, a: 0.22 },
        { x: 0.38, y: 0.44, r: 0.32, a: 0.16 },
        { x: 0.62, y: 0.55, r: 0.34, a: 0.16 },
        { x: 0.48, y: 0.62, r: 0.28, a: 0.14 },
      ];
      blobs.forEach(b => {
        const gx = b.x * size;
        const gy = b.y * size;
        const gr = b.r * size;
        const g = sCtx.createRadialGradient(gx, gy, 0, gx, gy, gr);
        g.addColorStop(0, innerColor.replace('{A}', String(b.a)));
        g.addColorStop(0.45, outerColor.replace('{A}', String(b.a * 0.55)));
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        sCtx.fillStyle = g;
        sCtx.fillRect(0, 0, size, size);
      });
      return c;
    };

    const bokehSilver = makeRadialSprite([
      [0, 'rgba(255, 255, 255, 1)'],
      [0.24, 'rgba(226, 232, 240, 0.88)'],
      [0.58, 'rgba(148, 163, 184, 0.28)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ], 64);
    const bokehTeal = makeRadialSprite([
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.28, 'rgba(0, 178, 169, 0.78)'],
      [0.62, 'rgba(0, 178, 169, 0.2)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ], 64);
    const bokehPink = makeRadialSprite([
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.28, 'rgba(239, 66, 111, 0.78)'],
      [0.62, 'rgba(239, 66, 111, 0.2)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ], 64);
    const bokehFiestaGold = makeRadialSprite([
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.28, 'rgba(255, 205, 0, 0.78)'],
      [0.62, 'rgba(255, 205, 0, 0.2)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ], 64);

    const starSilver = makeStarSprite('#FFFFFF', 'rgba(196, 206, 212, 0.58)', 96);
    const starTeal = makeStarSprite('#F0FDFA', 'rgba(0, 178, 169, 0.52)', 96);
    const starPink = makeStarSprite('#FFF1F2', 'rgba(239, 66, 111, 0.52)', 96);

    const smokeSilver = makeSmokePuffSprite('rgba(226, 232, 240, {A})', 'rgba(148, 163, 184, {A})', 160);
    const smokeTeal = makeSmokePuffSprite('rgba(0, 178, 169, {A})', 'rgba(196, 206, 212, {A})', 160);
    const smokePink = makeSmokePuffSprite('rgba(239, 66, 111, {A})', 'rgba(196, 206, 212, {A})', 160);

    // 84-Particle Spurs Stardust Field (Silver/White Bokeh & 4-Point Stars + Fiesta Accents)
    const dustParticles = Array.from({ length: 84 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vy: -0.18 - Math.random() * 0.38,
      vx: (Math.random() - 0.5) * 0.14,
      swayAmp: 0.15 + Math.random() * 0.3,
      size: i % 2 === 0 ? 5 + Math.random() * 11 : 7 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      speed: 1.5 + Math.random() * 2.2,
      isStar: i % 2 === 1,
      accentIdx: i % 10, // majority crisp silver/white, ~30% subtle Fiesta Teal/Pink/Gold
      baseAlpha: 0.35 + Math.random() * 0.55,
    }));

    // Edge rising volumetric smoke billows along left & right borders
    const edgeBillows = Array.from({ length: 24 }, (_, i) => ({
      side: i % 2 === 0 ? -1 : 1,
      xFrac: 0.04 + Math.random() * 0.09,
      y: Math.random() * height,
      vy: -0.45 - Math.random() * 0.45,
      size: 90 + Math.random() * 115,
      phase: Math.random() * Math.PI * 2,
      swayFreq: 0.007 + Math.random() * 0.005,
      alpha: 0.24 + Math.random() * 0.24,
      tint: i % 5 === 0 ? smokeTeal : i % 5 === 3 ? smokePink : smokeSilver,
    }));

    const onResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const isRosterCards = appStage === 'ROSTER_CARDS';
    const isTrophyReveal = appStage === 'TROPHY_REVEAL';
    const CYCLE_SEC = 3.8;
    let t = 0;

    const renderVortex = () => {
      ctx.clearRect(0, 0, width, height);
      t += 0.0166;

      const minDim = Math.min(width, height);
      const cx = width * 0.5;
      const cy = isTrophyReveal ? height * 0.53 : height * 0.48;
      const cycle = (t % CYCLE_SEC) / CYCLE_SEC;

      // 1. Continuous Multi-Strand Spurs Silver & Fiesta Smoke Tendrils Curling Up Left & Right Edges
      const drawSmokeStrand = (
        baseX: number,
        dir: number,
        phaseOffset: number,
        amp: number,
        outerW: number,
        innerW: number,
        alphaScale: number,
        outerRgb: string,
        midRgb: string
      ) => {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        const step = 18;
        for (let y = height + 20; y >= -20; y -= step) {
          const wave1 = Math.sin(y * 0.009 - t * 1.45 + phaseOffset) * amp * dir;
          const wave2 = Math.cos(y * 0.017 - t * 2.1 + phaseOffset * 1.3) * (amp * 0.42) * dir;
          const centerPull = Math.exp(-Math.pow((y - cy) / (height * 0.34), 2)) * (amp * 0.65) * dir;
          const px = baseX + wave1 + wave2 + centerPull;
          if (y === height + 20) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }

        // Wide translucent mist body
        ctx.strokeStyle = `rgba(${outerRgb}, ${0.14 * alphaScale})`;
        ctx.lineWidth = outerW;
        ctx.stroke();

        // Mid silk tendril fold
        ctx.strokeStyle = `rgba(${midRgb}, ${0.18 * alphaScale})`;
        ctx.lineWidth = outerW * 0.45;
        ctx.stroke();

        // Crisp Platinum-White filament core
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.22 * alphaScale})`;
        ctx.lineWidth = innerW;
        ctx.stroke();
        ctx.restore();
      };

      const edgeOffset = Math.max(24, width * 0.065);
      // Left 3 intertwined strands (Silver Mist + subtle Fiesta Teal accent strand)
      drawSmokeStrand(edgeOffset * 0.72, 1, 0.0, 22, 26, 3.2, 1.0, '196, 206, 212', '226, 232, 240');
      drawSmokeStrand(edgeOffset * 1.12, 1, 1.8, 28, 18, 2.2, 0.85, '0, 178, 169', '196, 206, 212');
      drawSmokeStrand(edgeOffset * 0.45, 1, 3.4, 16, 14, 1.8, 0.75, '203, 213, 225', '248, 250, 252');
      // Right 3 intertwined strands (Silver Mist + subtle Fiesta Pink accent strand)
      drawSmokeStrand(width - edgeOffset * 0.72, -1, 0.7, 22, 26, 3.2, 1.0, '196, 206, 212', '226, 232, 240');
      drawSmokeStrand(width - edgeOffset * 1.12, -1, 2.5, 28, 18, 2.2, 0.85, '239, 66, 111', '196, 206, 212');
      drawSmokeStrand(width - edgeOffset * 0.45, -1, 4.1, 16, 14, 1.8, 0.75, '203, 213, 225', '248, 250, 252');

      // Rising soft volumetric smoke puffs along both edges
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      edgeBillows.forEach(b => {
        b.y += b.vy;
        if (b.y < -b.size) {
          b.y = height + b.size * 0.6;
        }
        const bx = b.side < 0 ? width * b.xFrac : width * (1 - b.xFrac);
        const sway = Math.sin(b.y * b.swayFreq - t * 1.1 + b.phase) * 20 * -b.side;
        const vertFade = Math.sin(Math.max(0, Math.min(1, b.y / height)) * Math.PI);
        ctx.globalAlpha = b.alpha * vertFade;
        ctx.drawImage(b.tint, bx + sway - b.size / 2, b.y - b.size / 2, b.size, b.size);
      });
      ctx.restore();

      // 2. Synchronized Expanding Silver Energy Ring + Swirling Radial Smoke Burst (3.8s Cycle)
      if (!isRosterCards && cycle > 0.04 && cycle < 0.74) {
        const ringP = (cycle - 0.04) / 0.7;
        const easeOut = 1 - Math.pow(1 - ringP, 2.2);
        const ringRadius = minDim * (0.17 + easeOut * 0.28);
        const ringAlpha = Math.sin(ringP * Math.PI);

        // Radial Swirling Smoke Ring Puff Cloud around the Halo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const PUFFS = 16;
        for (let i = 0; i < PUFFS; i++) {
          const ang = (i / PUFFS) * Math.PI * 2 + ringP * 0.55;
          const wobble = Math.sin(ang * 3 + t * 2.2) * 10;
          const px = cx + Math.cos(ang) * (ringRadius + wobble);
          const py = cy + Math.sin(ang) * (ringRadius + wobble);
          const puffSize = minDim * (0.24 + ringP * 0.14);
          ctx.globalAlpha = ringAlpha * 0.42;
          const puffSprite = i % 4 === 1 ? smokeTeal : i % 4 === 3 ? smokePink : smokeSilver;
          ctx.drawImage(puffSprite, px - puffSize / 2, py - puffSize / 2, puffSize, puffSize);
        }
        ctx.restore();

        // Luminous Silver-White Energy Halo Ring
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${ringAlpha * 0.8})`;
        ctx.lineWidth = 3.5;
        ctx.shadowColor = '#C4CED4';
        ctx.shadowBlur = 28;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(196, 206, 212, ${ringAlpha * 0.36})`;
        ctx.lineWidth = 14;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Diagonal Bright Silver-White Light Beam Sweep Across Centerpiece
      if (!isRosterCards && cycle > 0.12 && cycle < 0.62) {
        const sweepP = (cycle - 0.12) / 0.5;
        const sweepAlpha = Math.sin(sweepP * Math.PI) * 0.88;
        const sweepTravel = (sweepP - 0.5) * minDim * 0.72;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.arc(cx, cy, minDim * 0.36, 0, Math.PI * 2);
        ctx.clip();

        ctx.translate(cx + sweepTravel * 0.72, cy - sweepTravel * 0.52);
        ctx.rotate(-0.66);
        const beamW = minDim * 0.14;
        const beamH = minDim * 0.85;
        const beamGrad = ctx.createLinearGradient(-beamW, 0, beamW, 0);
        beamGrad.addColorStop(0, 'rgba(196, 206, 212, 0)');
        beamGrad.addColorStop(0.28, `rgba(226, 232, 240, ${0.32 * sweepAlpha})`);
        beamGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.72 * sweepAlpha})`);
        beamGrad.addColorStop(0.72, `rgba(226, 232, 240, ${0.32 * sweepAlpha})`);
        beamGrad.addColorStop(1, 'rgba(196, 206, 212, 0)');
        ctx.fillStyle = beamGrad;
        ctx.fillRect(-beamW, -beamH / 2, beamW * 2, beamH);
        ctx.restore();
      }

      // 4. Crisp Upper-Left & Top Crest 4-Point Star Flares
      if (!isRosterCards) {
        const flare1 = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(t * 1.65)), 2);
        const flare2 = 0.2 + 0.8 * Math.pow(Math.max(0, Math.sin(t * 1.65 + 1.9)), 2);
        const f1Size = minDim * (0.14 + flare1 * 0.08);
        const f2Size = minDim * (0.11 + flare2 * 0.07);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = flare1 * 0.92;
        ctx.drawImage(
          starSilver,
          cx - minDim * 0.16 - f1Size / 2,
          cy - minDim * 0.15 - f1Size / 2,
          f1Size,
          f1Size
        );
        ctx.globalAlpha = flare2 * 0.88;
        ctx.drawImage(
          starSilver,
          cx + minDim * 0.05 - f2Size / 2,
          cy - minDim * 0.22 - f2Size / 2,
          f2Size,
          f2Size
        );
        ctx.restore();
      }

      // 5. Dense Spurs Silver & Fiesta Dust Field (Bokeh Orbs + Twinkling 4-Point Stars)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      dustParticles.forEach(p => {
        p.y += p.vy;
        p.x += p.vx + Math.sin(t * 1.2 + p.phase) * p.swayAmp;
        if (p.y < -20) {
          p.y = height + 20;
          p.x = Math.random() * width;
        }
        if (p.x < -20) p.x = width + 20;
        if (p.x > width + 20) p.x = -20;

        const twinkle = 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(t * p.speed + p.phase), 2);
        const drawSize = p.size * (0.75 + twinkle * 0.4);
        ctx.globalAlpha = p.baseAlpha * twinkle;

        let sprite = p.isStar ? starSilver : bokehSilver;
        if (p.accentIdx === 1) sprite = p.isStar ? starTeal : bokehTeal;
        else if (p.accentIdx === 4) sprite = p.isStar ? starPink : bokehPink;
        else if (p.accentIdx === 7 && !p.isStar) sprite = bokehFiestaGold;

        ctx.drawImage(
          sprite,
          p.x - drawSize / 2,
          p.y - drawSize / 2,
          drawSize,
          drawSize
        );
      });
      ctx.restore();

      animId = requestAnimationFrame(renderVortex);
    };

    renderVortex();
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
    };
  }, [appStage]);

  // =========================================================================
  // STAGE 3: REAL-TIME 3D WEBGL BASKETBALL HOOP & SHOT ARC IN TASK HUD
  // =========================================================================
  useEffect(() => {
    if (appStage !== 'ACTIVE_APP' || activeHub !== 'TASKS' || !hoopThreeRef.current) return;
    const { triggerShot, cleanup } = mountStrikeHoopScene(hoopThreeRef.current);
    shotTriggerRef.current = triggerShot;
    return () => {
      shotTriggerRef.current = null;
      cleanup();
    };
  }, [appStage, activeHub]);

  // --- HORIZONTAL RIGHT-TO-LEFT TOUCH/MOUSE DRAG CARD CONTROLS ---
  const CARD_STEP_PX = 215;

  const handleRosterSearchChange = (nextQuery: string) => {
    setRosterSearchQuery(nextQuery);
    const trimmed = nextQuery.trim().toLowerCase();
    if (!trimmed) {
      const currentIdx = Math.max(0, effectiveRoster.findIndex(m => m.id === currentUserId));
      setCardOffset(currentIdx);
      dragBaseOffsetRef.current = currentIdx;
      return;
    }

    const matches = effectiveRoster.filter(member =>
      member.name.toLowerCase().includes(trimmed) ||
      member.role.toLowerCase().includes(trimmed) ||
      member.category.toLowerCase().includes(trimmed) ||
      member.shift.toLowerCase().includes(trimmed) ||
      member.callTime.toLowerCase().includes(trimmed)
    );
    setCardOffset(0);
    dragBaseOffsetRef.current = 0;
    if (matches[0]) {
      setCurrentUserId(matches[0].id);
      setSelectedLoginShift(toCheckInShift(matches[0].shift));
    }
  };

  const handleCardDragStart = (clientX: number) => {
    if (filteredRoster.length === 0) return;
    dragStartXRef.current = clientX;
    dragBaseOffsetRef.current = cardOffset;
    setIsDraggingCard(true);
  };

  const handleCardDragMove = (clientX: number) => {
    if (dragStartXRef.current === null || filteredRoster.length === 0) return;
    const deltaX = clientX - dragStartXRef.current;
    const rawIndex = dragBaseOffsetRef.current - deltaX / CARD_STEP_PX;
    const clamped = Math.max(-0.35, Math.min(filteredRoster.length - 0.65, rawIndex));
    setCardOffset(clamped);

    const nearest = Math.max(0, Math.min(filteredRoster.length - 1, Math.round(clamped)));
    if (filteredRoster[nearest] && filteredRoster[nearest].id !== currentUserId) {
      setCurrentUserId(filteredRoster[nearest].id);
      setSelectedLoginShift(toCheckInShift(filteredRoster[nearest].shift));
      playSound('click');
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
    }
  };

  const handleCardDragEnd = () => {
    if (dragStartXRef.current === null) return;
    dragStartXRef.current = null;
    setIsDraggingCard(false);
    if (filteredRoster.length === 0) return;
    const snapped = Math.max(0, Math.min(filteredRoster.length - 1, Math.round(cardOffset)));
    setCardOffset(snapped);
    dragBaseOffsetRef.current = snapped;

    if (filteredRoster[snapped]) {
      setCurrentUserId(filteredRoster[snapped].id);
      setSelectedLoginShift(toCheckInShift(filteredRoster[snapped].shift));
    }
  };

  const selectCardByIndex = (idx: number) => {
    if (filteredRoster.length === 0) return;
    const clamped = Math.max(0, Math.min(filteredRoster.length - 1, idx));
    setCardOffset(clamped);
    dragBaseOffsetRef.current = clamped;
    if (filteredRoster[clamped]) {
      setCurrentUserId(filteredRoster[clamped].id);
      setSelectedLoginShift(toCheckInShift(filteredRoster[clamped].shift));
      playSound('click');
    }
  };

  // --- CREW CHECK-IN HANDLERS ---
  const handleCrewCheckIn = (memberId: string, shiftBlock: CheckInShift) => {
    const targetMember = effectiveRoster.find(m => m.id === memberId);
    setActiveRoster(prev =>
      prev.map(m =>
        m.id === memberId
          ? {
              ...m,
              shift: shiftBlock,
              callTime: targetMember?.shift === shiftBlock && targetMember.callTime !== 'OFF TODAY' && targetMember.callTime !== 'CALL-IN OUT TODAY'
                ? targetMember.callTime
                : DEFAULT_CALL_TIMES[shiftBlock],
              isOnFloor: true,
              isCallInOut: false
            }
          : m
      )
    );
    setDateScheduleOverrides(prev => {
      const dayMap = { ...(prev[activeDateKey] || {}) };
      const existing = dayMap[memberId];
      if (existing && (existing.shift === 'OFF' || existing.shift === 'CALL-IN' || existing.shift !== shiftBlock)) {
        dayMap[memberId] = {
          shift: shiftBlock,
          callTime: DEFAULT_CALL_TIMES[shiftBlock],
          isCallInOut: false,
          replacedBy: existing.replacedBy
        };
        return { ...prev, [activeDateKey]: dayMap };
      }
      return prev;
    });
    setCurrentUserId(memberId);
    if (targetMember) {
      logAudit('CHECKED IN', `${shiftBlock} SHIFT FLOOR`);
    }
    playSound('enter');
  };

  const toggleMemberCheckInStatus = (memberId: string, shiftOverride?: CheckInShift) => {
    const memberObj = effectiveRoster.find(m => m.id === memberId);
    if (!isManager && memberId !== currentUser.id) {
      setShowAdminPinModal(true);
      return;
    }
    setActiveRoster(prev =>
      prev.map(m => {
        if (m.id !== memberId) return m;
        const resolvedShift = shiftOverride || toCheckInShift(memberObj?.shift || m.shift);
        const nextFloor = shiftOverride ? true : !m.isOnFloor;
        return {
          ...m,
          shift: resolvedShift,
          isOnFloor: nextFloor,
          isCallInOut: nextFloor ? false : m.isCallInOut
        };
      })
    );
    playSound('click');
  };

  // --- MANAGER-ONLY 2-WEEK SCHEDULE, CALL-IN & LEAD ASSIGNMENT HANDLERS ---
  const openManagerModal = (target: 'SCHEDULE_EDITOR' | 'DISPATCH' | 'SUB') => {
    if (!isManager) {
      setPendingManagerModal(target);
      setShowAdminPinModal(true);
      return;
    }
    if (target === 'SCHEDULE_EDITOR') {
      setScheduleSearchFilter('');
      setShowScheduleEditorModal(true);
    } else if (target === 'DISPATCH') {
      setUploadSelectedDay(selectedDay);
      setUploadSelectedMonth(selectedMonth);
      setUploadSelectedYear(selectedYear);
      setShowUploadModal(true);
    } else if (target === 'SUB') {
      setShowSubModal(true);
    }
  };

  const handleUpdateMemberScheduleForDate = (
    memberId: string,
    newShift: ShiftBlock,
    newCallTime: string,
    isCallInOut = false,
    callInReason?: string,
    replacedBy?: string
  ) => {
    if (!isManager) return;
    setDateScheduleOverrides(prev => ({
      ...prev,
      [activeDateKey]: {
        ...(prev[activeDateKey] || {}),
        [memberId]: {
          shift: newShift,
          callTime: newCallTime.trim() || DEFAULT_CALL_TIMES[newShift],
          isCallInOut: isCallInOut || newShift === 'CALL-IN',
          callInReason: callInReason?.trim() ? callInReason.trim().toUpperCase() : undefined,
          replacedBy: replacedBy?.trim() ? replacedBy.trim().toUpperCase() : undefined
        }
      }
    }));
    const member = activeRoster.find(m => m.id === memberId);
    if (member) {
      logAudit(
        isCallInOut || newShift === 'CALL-IN' ? 'UPDATED CALL-IN' : 'UPDATED SHIFT',
        `${member.name}: ${newShift} (${selectedDay} ${MONTH_NAMES[selectedMonth].slice(0, 3)})`
      );
    }
    playSound('click');
  };

  const openCallInEditModal = (member: CrewMember) => {
    if (!isManager) {
      setShowAdminPinModal(true);
      return;
    }
    setEditingCallInMember(member);
    setEditCallInReason(member.callInReason || 'CALLED OUT SICK');
    setEditCallInSubName(member.replacedBy || '');
    setEditCallInStatus(member.callTime.startsWith('LATE CALL-IN') ? 'LATE' : 'CALL-IN');
  };

  const handleSaveCallInEdit = () => {
    if (!isManager || !editingCallInMember) return;
    const cleanReason = editCallInReason.trim().toUpperCase() || 'CALL-IN';
    const cleanSub = editCallInSubName.trim().toUpperCase();

    if (editCallInStatus === 'RESTORE_AM' || editCallInStatus === 'RESTORE_MID' || editCallInStatus === 'RESTORE_EVENT') {
      const restoredShift: CheckInShift =
        editCallInStatus === 'RESTORE_AM' ? 'AM' : editCallInStatus === 'RESTORE_MID' ? 'MID' : 'EVENT';
      const restoredTime = DEFAULT_CALL_TIMES[restoredShift];

      handleUpdateMemberScheduleForDate(
        editingCallInMember.id,
        restoredShift,
        restoredTime,
        false,
        undefined,
        undefined
      );
    } else if (editCallInStatus === 'LATE') {
      handleUpdateMemberScheduleForDate(
        editingCallInMember.id,
        'MID',
        `LATE CALL-IN (${cleanReason})`,
        false,
        cleanReason,
        cleanSub || undefined
      );
    } else {
      const label = cleanSub
        ? `CALL-IN OUT (${cleanReason}) • SUB: ${cleanSub}`
        : `CALL-IN OUT (${cleanReason})`;
      handleUpdateMemberScheduleForDate(
        editingCallInMember.id,
        'CALL-IN',
        label,
        true,
        cleanReason,
        cleanSub || undefined
      );

      if (cleanSub && !activeRoster.some(r => r.name === cleanSub)) {
        setActiveRoster(prev => [
          {
            id: `sub-${Date.now()}`,
            name: cleanSub,
            role: 'CREW',
            category: 'CREW',
            shift: 'MID',
            callTime: `COVERING ${editingCallInMember.name.split(' ')[0]}`,
            isOnFloor: true
          },
          ...prev
        ]);
      }
    }

    setEditingCallInMember(null);
    playSound('swish');
  };

  const handleUpdateEventLeadsForDate = () => {
    if (!isManager) return;
    const cleanLeads = leadsDraftInput.trim();
    if (!cleanLeads) return;
    setEventsDatabase(prev => {
      const existing = prev[activeDateKey] || currentEvent;
      return {
        ...prev,
        [activeDateKey]: {
          ...existing,
          leads: cleanLeads
        }
      };
    });
    logAudit('UPDATED LEADS', `${selectedDay} ${MONTH_NAMES[selectedMonth].slice(0, 3)}: ${cleanLeads.slice(0, 28)}`);
    playSound('click');
  };

  const handleBulkScheduleImport = () => {
    if (!isManager || !scheduleBulkPaste.trim()) return;
    const entries = scheduleBulkPaste.split(/\n|\|/).filter(l => l.trim().length > 0);
    const updatedDayOverrides: Record<string, DateScheduleAssignment> = {
      ...(dateScheduleOverrides[activeDateKey] || {})
    };
    let appliedCount = 0;

    entries.forEach(rawEntry => {
      const upper = rawEntry.toUpperCase().trim();
      const colonIdx = upper.indexOf(':');
      if (colonIdx === -1) return;

      const namePart = upper.slice(0, colonIdx).trim();
      const detailPart = upper.slice(colonIdx + 1).trim();

      const matchedMember = activeRoster.find(m =>
        m.name.includes(namePart) || namePart.includes(m.name.split(' ')[0])
      );
      if (!matchedMember) return;

      let parsedShift: ShiftBlock = toCheckInShift(matchedMember.shift);
      let isCallIn = false;

      if (detailPart.includes('CALL-IN') || detailPart.includes('CALLED IN') || detailPart.includes('OUT TODAY')) {
        parsedShift = 'CALL-IN';
        isCallIn = true;
      } else if (detailPart.includes('(OFF)') || detailPart === 'OFF' || detailPart.startsWith('OFF ')) {
        parsedShift = 'OFF';
      } else if (detailPart.includes('(AM)') || detailPart.includes('3:30') || detailPart.includes('AM SHIFT')) {
        parsedShift = 'AM';
      } else if (detailPart.includes('(MID)') || detailPart.includes('11:00') || detailPart.includes('11A') || detailPart.includes('2:00 PM') || detailPart.includes('MID')) {
        parsedShift = 'MID';
      } else if (detailPart.includes('(EVENT)') || detailPart.includes('5:00') || detailPart.includes('5P') || detailPart.includes('EVENT')) {
        parsedShift = 'EVENT';
      }

      const cleanCallTime = detailPart
        .replace(/\((AM|MID|EVENT|OFF)\)/gi, '')
        .trim() || DEFAULT_CALL_TIMES[parsedShift];

      updatedDayOverrides[matchedMember.id] = {
        shift: parsedShift,
        callTime: cleanCallTime,
        isCallInOut: isCallIn
      };
      appliedCount += 1;
    });

    if (appliedCount > 0) {
      setDateScheduleOverrides(prev => ({
        ...prev,
        [activeDateKey]: updatedDayOverrides
      }));
      logAudit(
        'UPLOADED 2-WK SCHEDULE',
        `${appliedCount} CREW (${selectedDay} ${MONTH_NAMES[selectedMonth].slice(0, 3)})`
      );
      setScheduleBulkPaste('');
      playSound('swish');
    }
  };

  const handleUnlockAdminPin = () => {
    const clean = adminPinInput.trim();
    if (clean === '210' || clean === '1999' || clean === '2014') {
      setAdminOverrideUnlocked(true);
      setShowAdminPinModal(false);
      setAdminPinInput('');
      playSound('swish');
      const next = pendingManagerModal;
      setPendingManagerModal(null);
      if (next === 'SCHEDULE_EDITOR') {
        setScheduleSearchFilter('');
        setShowScheduleEditorModal(true);
      } else if (next === 'DISPATCH') {
        setUploadSelectedDay(selectedDay);
        setUploadSelectedMonth(selectedMonth);
        setUploadSelectedYear(selectedYear);
        setShowUploadModal(true);
      } else if (next === 'SUB') {
        setShowSubModal(true);
      }
    } else {
      playSound('brick');
    }
  };

  // --- FLOOR COMMS HANDLER ---
  const handleSendFloorMessage = (presetMsg?: string) => {
    const body = (presetMsg || chatInput).trim();
    if (!body) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setFloorMessages(prev => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        sender: currentUser.name,
        role: currentUser.role,
        shift: currentUser.shift,
        text: body,
        timestamp: timeStr,
        isLead: currentUser.role === 'LEAD' || currentUser.role === 'MANAGEMENT'
      }
    ]);
    if (!presetMsg) setChatInput('');
    playSound('click');
  };

  // --- TASK & PRESET ACTIONS (WITH TARGETED PLAYER & SHIFT DING NOTIFICATIONS) ---
  const handleAssignTask = (task: TaskItem, member: CrewMember, isManualDispatch = false) => {
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t =>
        t.id === task.id
          ? {
              ...t,
              assignedTo: member.name,
              assignedShift: member.shift,
              targetShiftBlock:
                member.shift === 'AM' || member.shift === 'MID' || member.shift === 'EVENT'
                  ? member.shift
                  : t.targetShiftBlock,
              status: 'claimed' as const
            }
          : t
      );
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });
    logAudit(
      isManualDispatch ? 'ASSIGNED TO' : 'CLAIMED',
      isManualDispatch
        ? `${member.name} • ${task.roomTag || task.text.slice(0, 22)}`
        : task.roomTag || task.text.slice(0, 28)
    );
    setShowAssignModal(false);

    if (isManualDispatch) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

      const newNotif: AssignmentNotification = {
        id: `notif-${Date.now()}`,
        targetUserId: member.id,
        targetLabel: member.name,
        assignedBy: currentUser.name,
        taskId: task.id,
        taskText: task.text,
        level: task.level,
        roomTag: task.roomTag,
        timestamp: timeStr,
        readByUserIds: [],
        dingPlayedForUserIds: member.id === currentUserId ? [currentUserId] : []
      };

      setUserNotifications(prev => [newNotif, ...prev]);

      setFloorMessages(prev => [
        ...prev,
        {
          id: `msg-assign-${Date.now()}`,
          sender: currentUser.name,
          role: currentUser.role,
          shift: currentUser.shift,
          text: `@${member.name} — Manually assigned [${task.level}${task.roomTag ? ` • ${task.roomTag}` : ''}]: ${task.text}`,
          timestamp: timeStr,
          isLead: true
        }
      ]);

      playSound('ding');
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([80, 60, 120]);
      }
      setActiveToastNotif(newNotif);
      setTimeout(() => {
        setActiveToastNotif(prev => (prev?.id === newNotif.id ? null : prev));
      }, 6500);
    } else {
      playSound('click');
    }
  };

  const handleAssignTaskToShift = (task: TaskItem, shiftBlock: CheckInShift) => {
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t =>
        t.id === task.id
          ? {
              ...t,
              assignedTo: `${shiftBlock} SHIFT SQUAD`,
              assignedShift: shiftBlock,
              targetShiftBlock: shiftBlock,
              status: 'open' as const
            }
          : t
      );
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });

    logAudit('ASSIGNED SHIFT', `${shiftBlock} SHIFT • ${task.roomTag || task.text.slice(0, 22)}`);
    setShowAssignModal(false);

    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const newNotif: AssignmentNotification = {
      id: `notif-shift-${Date.now()}`,
      targetShift: shiftBlock,
      targetLabel: `${shiftBlock} SHIFT SQUAD`,
      assignedBy: currentUser.name,
      taskId: task.id,
      taskText: task.text,
      level: task.level,
      roomTag: task.roomTag,
      timestamp: timeStr,
      readByUserIds: [],
      dingPlayedForUserIds: [currentUserId]
    };

    setUserNotifications(prev => [newNotif, ...prev]);

    setFloorMessages(prev => [
      ...prev,
      {
        id: `msg-shift-${Date.now()}`,
        sender: currentUser.name,
        role: currentUser.role,
        shift: currentUser.shift,
        text: `@${shiftBlock} SHIFT — Assigned [${task.level}${task.roomTag ? ` • ${task.roomTag}` : ''}]: ${task.text}`,
        timestamp: timeStr,
        isLead: true
      }
    ]);

    playSound('ding');
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([80, 60, 120]);
    }
    setActiveToastNotif(newNotif);
    setTimeout(() => {
      setActiveToastNotif(prev => (prev?.id === newNotif.id ? null : prev));
    }, 6500);
  };

  const markSwish = (task: TaskItem) => {
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t =>
        t.id === task.id ? { ...t, status: 'completed' as const } : t
      );
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });
    playSound('swish');
    if (shotTriggerRef.current) shotTriggerRef.current('swish');
    logAudit('SWISHED', task.roomTag || task.text.slice(0, 28));
  };

  const markClank = (task: TaskItem) => {
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t =>
        t.id === task.id ? { ...t, status: 'missed' as const } : t
      );
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });
    playSound('brick');
    if (shotTriggerRef.current) shotTriggerRef.current('brick');
    logAudit('CLANKED', task.roomTag || task.text.slice(0, 28));
  };

  const toggleStrikeTask = (task: TaskItem) => {
    if (!isManager) {
      setShowAdminPinModal(true);
      return;
    }
    const isCancelled = task.status === 'cancelled';
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t => {
        if (t.id !== task.id) return t;
        return {
          ...t,
          status: isCancelled ? ('open' as const) : ('cancelled' as const),
          modNote: isCancelled ? undefined : 'STRUCK BY MGMT • OVERRIDE'
        };
      });
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });
    logAudit(isCancelled ? 'RESTORED' : 'STRUCK', task.roomTag || task.text.slice(0, 28));
    playSound('click');
  };

  const openEditTaskModal = (task: TaskItem) => {
    if (!isManager) {
      setShowAdminPinModal(true);
      return;
    }
    setEditingTask(task);
    setEditTaskText(task.text);
    setEditTaskModNote(task.modNote || 'UPPER MGMT CHANGE');
    setEditTaskDept(task.dept);
    setEditTaskTargetShift(task.targetShiftBlock || 'NONE');
  };

  const saveTaskEdit = () => {
    if (!isManager || !editingTask || !editTaskText.trim()) return;
    setEventsDatabase(prev => {
      const dayData = prev[activeDateKey] || currentEvent;
      const updated = dayData.tasks.map(t =>
        t.id === editingTask.id
          ? {
              ...t,
              text: editTaskText.toUpperCase(),
              dept: editTaskDept,
              targetShiftBlock: editTaskTargetShift === 'NONE' ? undefined : editTaskTargetShift,
              modNote: editTaskModNote.trim() ? editTaskModNote.toUpperCase() : undefined
            }
          : t
      );
      return { ...prev, [activeDateKey]: { ...dayData, tasks: updated } };
    });
    logAudit('EDITED', editingTask.roomTag || editTaskText.slice(0, 28));
    setEditingTask(null);
    playSound('click');
  };

  const handleDeployPreset = (preset: PresetTemplate) => {
    if (!isManager) return;
    const targetKey = `${uploadSelectedYear}-${uploadSelectedMonth}-${uploadSelectedDay}`;
    const resolvedShift = targetUploadShift !== 'ALL' ? targetUploadShift : preset.defaultTargetShift;
    const newItems: TaskItem[] = preset.items.map((item, idx) => ({
      id: `preset-${Date.now()}-${idx}`,
      level: preset.level,
      text: item.text,
      assignedTo: item.dept === 'GREG / FURNITURE' ? 'GREG (FURNITURE LEAD)' : resolvedShift ? `${resolvedShift} SHIFT SQUAD` : null,
      assignedShift: item.dept === 'GREG / FURNITURE' ? 'MID' : resolvedShift,
      targetShiftBlock: resolvedShift,
      status: item.cancelled ? 'cancelled' : item.dept === 'GREG / FURNITURE' ? 'claimed' : 'open',
      time: 'PRESET PACK',
      dept: item.dept,
      roomTag: preset.roomTag,
      modNote: item.cancelled ? 'STRUCK ON SPEC' : undefined
    }));

    setEventsDatabase(prev => {
      const existing = prev[targetKey] || {
        id: `evt-${targetKey}`,
        dateKey: targetKey,
        title: `ARENA SHIFT: ${uploadSelectedDay} ${MONTH_NAMES[uploadSelectedMonth]}`,
        config: 'CONCERT',
        isHome: true,
        time: '7:00 PM',
        resultOrTime: '7:00 PM',
        leads: 'Shift Lead On Duty',
        tasks: []
      };
      return {
        ...prev,
        [targetKey]: {
          ...existing,
          tasks: [...newItems, ...existing.tasks]
        }
      };
    });

    logAudit('DEPLOYED PACK', preset.title.slice(0, 28));
    setSelectedDay(uploadSelectedDay);
    setSelectedMonth(uploadSelectedMonth);
    setSelectedYear(uploadSelectedYear);
    setSelectedLevel(preset.level);
    setActiveHub('TASKS');
    setShowUploadModal(false);
    playSound('swish');
  };

  const handleDeployCustomBrief = () => {
    if (!isManager || !briefTextInput.trim()) return;
    const targetKey = `${uploadSelectedYear}-${uploadSelectedMonth}-${uploadSelectedDay}`;
    const lines = briefTextInput.split('\n').filter(l => l.trim().length > 0);
    const resolvedShift = targetUploadShift !== 'ALL' ? targetUploadShift : undefined;
    const newItems: TaskItem[] = lines.map((line, idx) => {
      const clean = line.replace(/^[-•*]\s*/, '').trim().toUpperCase();
      const autoGreg = clean.includes('COUCH') || clean.includes('LOVESEAT') || clean.includes('LOUNGE') || clean.includes('GREG');
      const resolvedDept: DeptOwner = autoGreg ? 'GREG / FURNITURE' : targetUploadDept;
      return {
        id: `task-${Date.now()}-${idx}`,
        level: targetUploadLevel,
        text: clean,
        assignedTo: resolvedDept === 'GREG / FURNITURE' ? 'GREG (FURNITURE LEAD)' : resolvedShift ? `${resolvedShift} SHIFT SQUAD` : null,
        assignedShift: resolvedDept === 'GREG / FURNITURE' ? 'MID' : resolvedShift,
        targetShiftBlock: resolvedShift,
        status: resolvedDept === 'GREG / FURNITURE' ? 'claimed' : 'open',
        time: 'MGMT DISPATCH',
        dept: resolvedDept,
        roomTag: targetRoomTag.trim() ? targetRoomTag.toUpperCase() : undefined,
        modNote: 'CUSTOM MGMT REQUEST'
      };
    });

    setEventsDatabase(prev => {
      const existing = prev[targetKey] || {
        id: `evt-${targetKey}`,
        dateKey: targetKey,
        title: `ARENA SHIFT: ${uploadSelectedDay} ${MONTH_NAMES[uploadSelectedMonth]}`,
        config: 'CLASSIC COURT',
        isHome: true,
        time: '7:00 PM',
        resultOrTime: '7:00 PM',
        leads: 'Shift Lead On Duty',
        tasks: []
      };
      return {
        ...prev,
        [targetKey]: {
          ...existing,
          tasks: [...newItems, ...existing.tasks]
        }
      };
    });

    logAudit('DISPATCHED', `${newItems.length} TASKS TO ${targetUploadLevel}`);
    setSelectedDay(uploadSelectedDay);
    setSelectedMonth(uploadSelectedMonth);
    setSelectedYear(uploadSelectedYear);
    setSelectedLevel(targetUploadLevel);
    setActiveHub('TASKS');
    setBriefTextInput('');
    setTargetRoomTag('');
    setShowUploadModal(false);
    playSound('swish');
  };

  const handleSaveNewPreset = () => {
    if (!isManager || !newPresetTitle.trim() || !newPresetLines.trim()) return;
    const lines = newPresetLines.split('\n').filter(l => l.trim().length > 0);
    const created: PresetTemplate = {
      id: `custom-preset-${Date.now()}`,
      title: newPresetTitle.toUpperCase(),
      category: newPresetCategory,
      level: newPresetLevel,
      dept: newPresetDept,
      roomTag: newPresetRoom.trim() ? newPresetRoom.toUpperCase() : undefined,
      items: lines.map(l => ({
        text: l.replace(/^[-•*]\s*/, '').trim().toUpperCase(),
        dept: newPresetDept
      }))
    };

    setPresets(prev => [created, ...prev]);
    setNewPresetTitle('');
    setNewPresetRoom('');
    setNewPresetLines('');
    setDispatchTab('PRESETS');
    playSound('swish');
  };

  const handleCreateNewEvent = () => {
    if (!isManager || !newEventTitle.trim()) return;
    const targetKey = `${selectedYear}-${selectedMonth}-${selectedDay}`;
    const created: CalendarEvent = {
      id: `evt-${Date.now()}`,
      dateKey: targetKey,
      title: newEventTitle.toUpperCase(),
      config: newEventConfig,
      isHome: false,
      time: newEventTime,
      resultOrTime: newEventTime,
      leads: newEventLeads,
      tasks: []
    };
    setEventsDatabase(prev => ({ ...prev, [targetKey]: created }));
    setNewEventTitle('');
    setShowAddEventModal(false);
  };

  const handleAddSub = () => {
    if (!isManager || !newSubName.trim()) return;
    const newId = `sub-${Date.now()}`;
    const cleanName = newSubName.toUpperCase();
    const callTime = DEFAULT_CALL_TIMES[newSubShift];
    setActiveRoster(prev => [
      { id: newId, name: cleanName, role: 'CREW', category: 'CREW', shift: newSubShift, callTime, isOnFloor: true },
      ...prev
    ]);
    if (replacingMemberId) {
      const targetOut = activeRoster.find(m => m.id === replacingMemberId);
      setDateScheduleOverrides(prev => ({
        ...prev,
        [activeDateKey]: {
          ...(prev[activeDateKey] || {}),
          [replacingMemberId]: {
            shift: 'CALL-IN',
            callTime: `CALL-IN OUT • COVERED BY ${cleanName}`,
            isCallInOut: true,
            callInReason: 'CALL-IN REPLACEMENT',
            replacedBy: cleanName
          }
        }
      }));
      if (targetOut) {
        logAudit('FILLED CALL-IN', `${cleanName} COVERING FOR ${targetOut.name}`);
      }
    } else {
      logAudit('ADDED SUB', `${cleanName} (${newSubShift})`);
    }
    setRosterSearchQuery('');
    setCardOffset(0);
    dragBaseOffsetRef.current = 0;
    setCurrentUserId(newId);
    setReplacingMemberId('');
    setNewSubName('');
    setShowSubModal(false);
    playSound('enter');
  };

  const daysInCurrentMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  const firstDayOfMonthIndex = new Date(selectedYear, selectedMonth, 1).getDay();

  // =========================================================================
  // STAGE 1A: SPURS SILVER, BLACK & WHITE CREST + FIESTA VORTEX STAGE
  // =========================================================================
  if (appStage === 'VAULT_TRIGGER') {
    return (
      <div
        onClick={() => {
          playSound('enter');
          setAppStage('TROPHY_REVEAL');
        }}
        className="fixed inset-0 z-50 bg-[radial-gradient(circle_at_50%_48%,#1B1F27_0%,#0B0D12_40%,#040507_74%,#000000_100%)] text-white flex flex-col items-center justify-between cursor-pointer select-none overflow-hidden"
      >
        <SpursBasketballPeripheralPics variant="CREST" />
        <canvas ref={vortexCanvasRef} className="absolute inset-0 z-[8] pointer-events-none" />
        <div ref={vaultThreeRef} className="absolute inset-0 z-10 pointer-events-none" />

        {/* Subtle Center Specular Star Glint */}
        <div className="absolute inset-0 z-[16] pointer-events-none overflow-hidden flex items-center justify-center">
          <div className="relative w-72 h-72">
            <Sparkles
              size={22}
              className="animate-star-glint absolute top-8 left-8 text-white drop-shadow-[0_0_14px_rgba(255,255,255,0.95)]"
            />
          </div>
        </div>

        {/* Top Bar Controls */}
        <div className="relative z-20 w-full flex justify-between items-center px-5 pt-10">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setAppStage('ROSTER_CARDS');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#090B0E]/85 border border-[#C4CED4]/55 text-[#E2E8F0] text-xs font-bold tracking-wider hover:bg-white hover:text-black transition whitespace-nowrap"
          >
            Skip to Check-In
          </button>

          <div className="flex items-center gap-2.5">
            <div className="p-0.5 rounded-full border border-[#C4CED4]/70 bg-[#090B0E]/90 shadow-[0_0_20px_rgba(196,206,212,0.28)]">
              <TexasSpursHeaderLogo sizeClass="w-10 h-10" />
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAudioEnabled(!audioEnabled);
              }}
              aria-label="Toggle arena audio"
              className="w-10 h-10 rounded-full border border-[#C4CED4]/80 bg-gradient-to-br from-[#FFFFFF] via-[#C4CED4] to-[#64748B] text-[#09090B] flex items-center justify-center shadow-[0_0_20px_rgba(196,206,212,0.4)] hover:scale-105 transition"
            >
              {audioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          </div>
        </div>

        {/* Central Crest Title + Spurs Silver & Fiesta Pill CTA */}
        <div className="relative z-20 flex flex-col items-center text-center px-4 mb-10 pointer-events-none">
          <span className="text-[11px] font-black tracking-[0.34em] text-[#E2E8F0] uppercase block mb-1 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
            SAN ANTONIO SPURS &middot; 5X CHAMPIONS
          </span>
          <div className="flex items-center justify-center gap-1.5 mb-2">
            <span className="h-[2px] w-7 bg-[#00B2A9]" />
            <span className="h-[2px] w-7 bg-[#EF426F]" />
            <span className="h-[2px] w-7 bg-[#FFCD00]" />
          </div>
          <span className="text-[10px] font-mono font-bold tracking-[0.26em] text-[#C4CED4] block mb-5">
            1999 &middot; 2003 &middot; 2005 &middot; 2007 &middot; 2014
          </span>
          <div className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-[#181B22]/95 via-[#2B313C]/95 to-[#181B22]/95 border border-[#C4CED4]/75 shadow-[0_0_32px_rgba(196,206,212,0.32)]">
            <Sparkles size={15} className="text-white" />
            <span className="text-xs font-bold tracking-wide text-white whitespace-nowrap">
              Touch Spurs Crest to Reveal Trophies
            </span>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 1B: SPURS SILVER/BLACK/WHITE MONUMENT + 5 LARRY O'BRIEN TROPHIES
  // =========================================================================
  if (appStage === 'TROPHY_REVEAL') {
    return (
      <div
        onClick={() => {
          playSound('enter');
          setAppStage('ROSTER_CARDS');
        }}
        className="fixed inset-0 z-50 bg-[radial-gradient(circle_at_50%_48%,#1B1F27_0%,#0B0D12_40%,#040507_74%,#000000_100%)] text-white flex flex-col items-center justify-between cursor-pointer select-none overflow-hidden"
      >
        <SpursBasketballPeripheralPics variant="TROPHY" />
        <canvas ref={vortexCanvasRef} className="absolute inset-0 z-[8] pointer-events-none" />
        <div ref={trophyThreeRef} className="absolute inset-0 z-10 pointer-events-none" />

        <div className="relative z-20 w-full flex justify-between items-center px-5 pt-10">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setAppStage('VAULT_TRIGGER');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#090B0E]/85 border border-[#C4CED4]/60 text-[#E2E8F0] text-xs font-bold hover:bg-white hover:text-black transition whitespace-nowrap"
          >
            <RotateCcw size={13} /> Replay Crest
          </button>

          <div className="flex items-center gap-2">
            <div className="p-0.5 rounded-full border border-[#C4CED4]/70 bg-[#090B0E]/90 shadow-[0_0_18px_rgba(196,206,212,0.28)]">
              <TexasSpursHeaderLogo sizeClass="w-9 h-9" />
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#090B0E]/90 border border-[#C4CED4]/60 text-[10px] font-black uppercase text-white whitespace-nowrap">
              <Trophy size={12} className="text-[#FFCD00]" /> 5X DYNASTY
            </div>
          </div>
        </div>

        <div className="relative z-20 flex flex-col items-center justify-between h-full py-4 pointer-events-none">
          <div className="flex flex-col items-center text-center mt-1">
            <h1 className="text-2xl sm:text-3xl font-black italic tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-[#FFFFFF] via-[#E2E8F0] to-[#94A3B8] uppercase drop-shadow-[0_4px_18px_rgba(255,255,255,0.3)]">
              SPURS OPS PULSE
            </h1>
            <div className="flex items-center justify-center gap-1.5 mt-1.5">
              <span className="h-[2px] w-6 bg-[#00B2A9]" />
              <span className="h-[2px] w-6 bg-[#EF426F]" />
              <span className="h-[2px] w-6 bg-[#FFCD00]" />
            </div>
            <span className="text-[10px] font-black tracking-[0.28em] text-[#C4CED4] uppercase mt-1">
              FROST BANK CENTER &middot; 1999 &middot; 2003 &middot; 2005 &middot; 2007 &middot; 2014
            </span>
          </div>

          <div className="mb-8 text-center">
            <div className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-[#181B22]/95 via-[#2B313C]/95 to-[#181B22]/95 border border-[#C4CED4]/75 shadow-[0_0_35px_rgba(196,206,212,0.38)]">
              <Sparkles size={15} className="text-white" />
              <span className="text-xs font-bold tracking-wide text-white whitespace-nowrap">
                Touch Championship Trophies to Enter
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: HORIZONTAL RIGHT-TO-LEFT TOUCH-DRAG CREW CHECK-IN + SEARCH
  // =========================================================================
  if (appStage === 'ROSTER_CARDS') {
    const activeIndex = filteredRoster.length > 0
      ? Math.max(0, Math.min(filteredRoster.length - 1, Math.round(cardOffset)))
      : 0;
    const focusedMember = filteredRoster[activeIndex] || currentUser;
    const isDraftWeek = activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE';

    return (
      <div className="relative min-h-screen bg-[radial-gradient(circle_at_50%_46%,#1B1F27_0%,#0B0D12_42%,#040507_76%,#000000_100%)] text-white font-sans overflow-hidden select-none flex flex-col items-center justify-between py-5 px-4">
        <canvas ref={vortexCanvasRef} className="absolute inset-0 pointer-events-none z-0" />

        {/* Subtle Silver & Fiesta Studio Halo Behind Center Card */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-0">
          <div className="w-[340px] h-[340px] rounded-full bg-[radial-gradient(circle,rgba(196,206,212,0.2)_0%,rgba(0,178,169,0.08)_46%,transparent_72%)]" />
        </div>

        <div className="w-full max-w-xs z-20 space-y-2.5">
          <div className="text-center">
            <span className="text-[11px] font-black uppercase tracking-[0.3em] text-[#C4CED4] block mb-0.5">
              FROST BANK CENTER &middot; CREW CHECK-IN
            </span>
            <h2 className="text-2xl sm:text-3xl font-black italic tracking-tight text-white uppercase">
              SELECT PLAYER CARD
            </h2>
            <p className="text-[10px] font-bold text-[#A1A1AA] uppercase mt-0.5 flex items-center justify-center gap-1.5">
              <ChevronLeft size={13} className="text-[#C4CED4]" />
              SWIPE OR SEARCH ROSTER TO CHECK IN
              <ChevronRight size={13} className="text-[#C4CED4]" />
            </p>
          </div>

          {/* ACTIVE DATE & WEEK 1 FINAL / WEEK 2 DRAFT SWITCHER */}
          <div className="flex items-center justify-between rounded-xl bg-[#090B0E]/90 border border-white/15 px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => setSelectedDay(d => Math.max(1, d - 1))}
              disabled={selectedDay <= 1}
              aria-label="Previous shift date"
              className="p-1 rounded-lg bg-white/10 text-[#E2E8F0] disabled:opacity-30 hover:bg-white hover:text-black transition"
            >
              <ChevronLeft size={13} />
            </button>

            <div className="text-center">
              <span className="text-[10px] font-black uppercase text-white block leading-none">
                {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)} {selectedYear}
              </span>
              <span className={`text-[9px] font-black uppercase tracking-wider block mt-0.5 ${
                isDraftWeek ? 'text-[#FFCD00]' : 'text-[#00B2A9]'
              }`}>
                {activeWeekStatus}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSelectedDay(d => Math.min(daysInCurrentMonth, d + 1))}
              disabled={selectedDay >= daysInCurrentMonth}
              aria-label="Next shift date"
              className="p-1 rounded-lg bg-white/10 text-[#E2E8F0] disabled:opacity-30 hover:bg-white hover:text-black transition"
            >
              <ChevronRight size={13} />
            </button>
          </div>

          {/* SPURS SILVER & OBSIDIAN CHECK-IN SEARCH BOX */}
          <div className="relative flex items-center rounded-2xl bg-[#090B0E]/95 border border-[#C4CED4]/45 shadow-[0_0_24px_rgba(196,206,212,0.16)] focus-within:border-white focus-within:shadow-[0_0_30px_rgba(255,255,255,0.28)] transition-all px-3.5 py-2.5">
            <Search size={16} className="text-[#C4CED4] flex-shrink-0 mr-2.5" />
            <input
              type="text"
              value={rosterSearchQuery}
              onChange={(e) => handleRosterSearchChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Search name, role, or shift..."
              aria-label="Search crew roster for check-in"
              className="w-full bg-transparent text-xs font-bold text-white placeholder-[#71717A] focus:outline-none tracking-wide"
            />
            {rosterSearchQuery ? (
              <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                <span className="text-[9px] font-mono font-black text-white uppercase whitespace-nowrap">
                  {filteredRoster.length} MATCH
                </span>
                <button
                  type="button"
                  onClick={() => handleRosterSearchChange('')}
                  aria-label="Clear crew search"
                  className="p-1 rounded-lg bg-white/10 hover:bg-white hover:text-black text-[#E2E8F0] transition"
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <span className="text-[9px] font-mono font-bold text-[#71717A] uppercase flex-shrink-0 ml-2 whitespace-nowrap">
                {effectiveRoster.length} CREW
              </span>
            )}
          </div>
        </div>

        <div
          className="relative w-full max-w-md h-80 flex items-center justify-center cursor-grab active:cursor-grabbing z-10 touch-pan-y"
          style={{ perspective: '1200px' }}
          onTouchStart={(e) => handleCardDragStart(e.touches[0].clientX)}
          onTouchMove={(e) => handleCardDragMove(e.touches[0].clientX)}
          onTouchEnd={handleCardDragEnd}
          onMouseDown={(e) => handleCardDragStart(e.clientX)}
          onMouseMove={(e) => handleCardDragMove(e.clientX)}
          onMouseUp={handleCardDragEnd}
          onMouseLeave={handleCardDragEnd}
        >
          <div className="absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-[#030406] via-[#030406]/75 to-transparent pointer-events-none z-30" />
          <div className="absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-[#030406] via-[#030406]/75 to-transparent pointer-events-none z-30" />

          {/* Subtle Silver Floor Reflection Directly Under Active Card */}
          <div className="absolute bottom-1 left-1/2 -translate-x-1/2 w-56 h-8 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(196,206,212,0.3)_0%,transparent_72%)] pointer-events-none z-0" />

          {filteredRoster.length === 0 ? (
            <div className="relative z-20 w-60 h-68 rounded-[28px] p-5 flex flex-col items-center justify-center text-center bg-[radial-gradient(circle_at_50%_40%,rgba(30,36,46,0.55)_0%,rgba(9,11,14,0.96)_65%,#030406_100%)] border-2 border-[#C4CED4]/50 shadow-[0_0_45px_rgba(196,206,212,0.22)]">
              <Search size={28} className="text-[#C4CED4] mb-3" />
              <p className="text-sm font-black uppercase text-white tracking-tight">
                No Crew Match "{rosterSearchQuery}"
              </p>
              <p className="text-[10px] font-bold text-[#A1A1AA] uppercase mt-1 mb-4">
                Try a first name, role, or shift
              </p>
              <div className="flex gap-2 w-full">
                <button
                  type="button"
                  onClick={() => handleRosterSearchChange('')}
                  className="flex-1 py-2 rounded-xl bg-white text-black font-black text-[10px] uppercase tracking-wider hover:bg-[#C4CED4] transition"
                >
                  Clear Search
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewSubName(rosterSearchQuery.toUpperCase());
                    openManagerModal('SUB');
                  }}
                  className="flex-1 py-2 rounded-xl bg-white/10 border border-white/20 text-white font-black text-[10px] uppercase tracking-wider hover:bg-white hover:text-black transition"
                >
                  + Add Sub
                </button>
              </div>
            </div>
          ) : (
            filteredRoster.map((member, idx) => {
              const diff = idx - cardOffset;
              const absDiff = Math.abs(diff);
              if (absDiff > 3.2) return null;

              const isCenter = absDiff < 0.45;
              const translateX = diff * 210;
              const translateZ = -absDiff * 110;
              const rotateY = Math.max(-35, Math.min(35, -diff * 18));
              const scale = isCenter ? 1.04 : Math.max(0.78, 1 - absDiff * 0.1);
              const opacity = Math.max(0.18, 1 - absDiff * 0.34);
              const blurPx = isCenter ? 0 : Math.min(4, absDiff * 1.6);
              const isCardManager = member.role === 'LEAD' || member.role === 'MANAGEMENT';
              const isOutToday = member.isCallInOut || member.shift === 'CALL-IN';
              const isOffToday = member.shift === 'OFF';

              return (
                <div
                  key={member.id}
                  onClick={() => {
                    if (!isDraggingCard && !isCenter) selectCardByIndex(idx);
                  }}
                  style={{
                    transform: `translate3d(${translateX}px, 0px, ${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                    opacity,
                    filter: `blur(${blurPx}px)`,
                    zIndex: Math.round(30 - absDiff * 5),
                    transition: isDraggingCard ? 'none' : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.32s ease, filter 0.32s ease'
                  }}
                  className={`absolute w-56 h-72 rounded-[28px] p-5 flex flex-col items-center justify-between text-center border-2 overflow-hidden ${
                    isCenter
                      ? 'bg-[radial-gradient(circle_at_50%_38%,rgba(36,42,54,0.68)_0%,rgba(9,11,14,0.97)_62%,#030406_100%)] border-[#E2E8F0]/80 shadow-[0_0_52px_rgba(196,206,212,0.3),inset_0_1px_1px_rgba(255,255,255,0.45)]'
                      : 'bg-[#090B0E]/90 border-white/15 cursor-pointer'
                  }`}
                >
                  {isCenter && (
                    <>
                      {/* Fiesta Top Accent Stripe + Diagonal Silver Shimmer Sweep */}
                      <div className="absolute top-0 inset-x-0 h-[3px] flex">
                        <span className="flex-1 bg-[#00B2A9]" />
                        <span className="flex-1 bg-[#EF426F]" />
                        <span className="flex-1 bg-[#FFCD00]" />
                      </div>
                      <div
                        className="animate-gold-sweep absolute -inset-y-12 left-0 w-24 bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none"
                      />
                      <Sparkles
                        size={14}
                        className="animate-star-glint absolute top-3 left-2.5 text-white pointer-events-none drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]"
                      />
                    </>
                  )}

                  <div className="relative z-10 w-full flex justify-between items-center gap-1">
                    <div className="flex items-center gap-1">
                      <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                        isCenter ? 'bg-white text-black' : 'bg-white/10 text-neutral-400'
                      }`}>
                        {member.category}
                      </span>
                      {isCardManager && (
                        <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded-full bg-[#00B2A9]/20 text-[#5EEAD4] border border-[#00B2A9]/50 inline-flex items-center gap-0.5">
                          <ShieldCheck size={9} /> ADMIN
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono font-bold text-[#C4CED4]">
                      #{String(idx + 1).padStart(2, '0')}
                    </span>
                  </div>

                  <div className="relative z-10 flex flex-col items-center">
                    <div className={`relative w-20 h-20 rounded-[22px] flex items-center justify-center font-black text-3xl border-2 transition-all overflow-hidden ${
                      isCenter
                        ? 'bg-[radial-gradient(circle_at_38%_32%,#FFFFFF_0%,#C4CED4_45%,#334155_95%)] text-[#09090B] border-white shadow-[0_0_28px_rgba(226,232,240,0.5),inset_0_2px_4px_rgba(255,255,255,0.8)]'
                        : 'bg-[#0C0F14] text-neutral-400 border-white/15'
                    }`}>
                      {isCenter && (
                        <>
                          <div className="absolute inset-1 rounded-[17px] border border-black/20 pointer-events-none" />
                          <div className="absolute -top-2 -left-2 w-10 h-10 rounded-full bg-white/40 pointer-events-none" />
                        </>
                      )}
                      <span className="relative z-10 drop-shadow-[0_1px_1px_rgba(255,255,255,0.45)]">{member.name[0]}</span>
                      <div className="absolute bottom-1 right-1 z-10">
                        <TexasSpursHeaderLogo sizeClass="w-5 h-5" />
                      </div>
                    </div>
                    {userNotifications.some(n => n.targetUserId === member.id && !n.readByUserIds.includes(member.id)) && (
                      <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFCD00] text-black text-[8px] font-black uppercase">
                        <Bell size={9} /> NEW TASK
                      </span>
                    )}
                  </div>

                  <div className="relative z-10 w-full">
                    <h3 className={`text-xl font-black uppercase tracking-tight leading-tight ${
                      isCenter ? 'text-white drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]' : 'text-neutral-400'
                    }`}>
                      {member.name}
                    </h3>
                    <span className="text-[10px] font-black tracking-[0.2em] text-[#C4CED4] uppercase block mt-1">
                      {member.role}
                    </span>
                  </div>

                  <div className={`relative z-10 w-full py-1.5 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border leading-tight ${
                    isOutToday
                      ? 'bg-[#EF426F]/25 border-[#EF426F] text-[#FDA4AF]'
                      : isOffToday
                      ? 'bg-white/5 border-white/20 text-[#A1A1AA]'
                      : member.isOnFloor
                      ? 'bg-[#00B2A9]/20 border-[#00B2A9] text-[#5EEAD4]'
                      : isDraftWeek
                      ? 'bg-[#FFCD00]/15 border-[#FFCD00]/50 text-[#FFCD00]'
                      : 'bg-white/5 border-[#C4CED4]/30 text-[#E2E8F0]'
                  }`}>
                    {isOutToday
                      ? 'CALL-IN OUT TODAY'
                      : isOffToday
                      ? 'OFF TODAY'
                      : member.isOnFloor
                      ? `CHECKED IN · ${member.shift} (${member.callTime})`
                      : isDraftWeek
                      ? `DRAFT CALL: ${member.callTime}`
                      : `CALL TIME: ${member.callTime}`}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-4 z-20">
          <button
            onClick={() => selectCardByIndex(activeIndex - 1)}
            disabled={filteredRoster.length === 0 || activeIndex === 0}
            className="p-2 rounded-full bg-white/10 border border-[#C4CED4]/40 text-white disabled:opacity-30 hover:bg-white hover:text-black transition"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-xs font-mono font-black text-[#E2E8F0] tracking-widest">
            {filteredRoster.length > 0 ? `${activeIndex + 1} / ${filteredRoster.length}` : '0 / 0'}
          </span>
          <button
            onClick={() => selectCardByIndex(activeIndex + 1)}
            disabled={filteredRoster.length === 0 || activeIndex >= filteredRoster.length - 1}
            className="p-2 rounded-full bg-white/10 border border-[#C4CED4]/40 text-white disabled:opacity-30 hover:bg-white hover:text-black transition"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="w-full max-w-xs z-20 space-y-2.5">
          {/* Dynamic Call Time & Week Status Sync Callout */}
          {filteredRoster.length > 0 && (
            <div className={`rounded-xl px-3 py-2 border text-center ${
              focusedMember.isCallInOut || focusedMember.shift === 'CALL-IN'
                ? 'bg-[#290B14]/90 border-[#EF426F]/70 text-[#FDA4AF]'
                : focusedMember.shift === 'OFF'
                ? 'bg-[#090B0E]/95 border-white/20 text-[#D4D4D8]'
                : isDraftWeek
                ? 'bg-[#FFCD00]/10 border-[#FFCD00]/50 text-[#FFCD00]'
                : 'bg-[#0A1318]/95 border-[#00B2A9]/60 text-[#5EEAD4]'
            }`}>
              <span className="text-[10px] font-black uppercase tracking-wider block leading-snug">
                {focusedMember.isCallInOut || focusedMember.shift === 'CALL-IN'
                  ? 'CALL-IN OUT TODAY — TAP A SHIFT BELOW TO COVER'
                  : focusedMember.shift === 'OFF'
                  ? `OFF TODAY • ${isDraftWeek ? 'WEEK 2 DRAFT' : 'WEEK 1 FINAL'} (TAP SHIFT TO COVER)`
                  : isDraftWeek
                  ? `DRAFT CALL TIME: ${focusedMember.callTime} • WEEK 2 DRAFT`
                  : `SCHEDULED TODAY: ${focusedMember.callTime} • WEEK 1 FINAL`}
              </span>
            </div>
          )}

          <div className="bg-[#090B0E]/95 border border-[#C4CED4]/30 rounded-2xl p-2.5">
            <span className="text-[10px] font-black text-[#C4CED4] uppercase tracking-widest block text-center mb-2">
              {focusedMember.shift === 'OFF' || focusedMember.shift === 'CALL-IN'
                ? 'COVER A DIFFERENT SHIFT BLOCK'
                : 'SCHEDULED SHIFT PRE-SELECTED (TAP TO COVER ANOTHER)'}
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: 'AM', label: 'MORNING', time: '3:30A-12P' },
                { id: 'MID', label: 'MID-DAY', time: '11A-7P' },
                { id: 'EVENT', label: 'EVENT', time: '5P-12:30A' }
              ] as const).map(s => (
                <button
                  key={s.id}
                  onClick={() => {
                    setSelectedLoginShift(s.id);
                    playSound('click');
                  }}
                  className={`py-2 px-1 rounded-xl border text-center transition ${
                    selectedLoginShift === s.id
                      ? 'bg-white/20 border-white text-white shadow-[0_0_16px_rgba(255,255,255,0.28)]'
                      : 'bg-black/60 border-white/10 text-[#71717A] hover:text-white'
                  }`}
                >
                  <span className="text-[10px] font-black block leading-none">{s.label}</span>
                  <span className="text-[8px] font-mono font-bold block mt-1 opacity-80">{s.time}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            disabled={filteredRoster.length === 0}
            onClick={() => {
              handleCrewCheckIn(focusedMember.id, selectedLoginShift);
              setRosterSearchQuery('');
              setAppStage('ACTIVE_APP');
              setActiveHub('TASKS');
            }}
            className="w-full py-4 bg-gradient-to-r from-[#E2E8F0] via-[#FFFFFF] to-[#C4CED4] text-[#09090B] font-black text-xs uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 shadow-[0_0_32px_rgba(255,255,255,0.3)] disabled:opacity-40 active:scale-95 transition whitespace-nowrap"
          >
            CREW CHECK-IN: {focusedMember.name} ({selectedLoginShift}) <ArrowRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 3: FULL 4-HUB SPURS OPS PULSE APPLICATION + FLOOR COMMS DRAWER
  // =========================================================================
  const filteredTasks = dayTasks.filter(t => {
    if (t.level !== selectedLevel) return false;
    if (deptFilter !== 'ALL' && t.dept !== deptFilter) return false;
    return true;
  });

  const morningCrew = effectiveRoster.filter(m => m.shift === 'AM' && !m.isCallInOut);
  const midCrew = effectiveRoster.filter(m => m.shift === 'MID' && !m.isCallInOut);
  const eventCrew = effectiveRoster.filter(m => m.shift === 'EVENT' && !m.isCallInOut);
  const offAndCallInCrew = effectiveRoster.filter(m => m.isCallInOut || m.shift === 'CALL-IN' || m.shift === 'OFF');

  return (
    <div className={`relative min-h-screen font-sans antialiased pb-28 selection:bg-white selection:text-black ${
      isFiesta ? 'bg-[#040608] text-white' : 'bg-[#030406] text-white'
    }`}>

      {/* REAL-TIME ASSIGNMENT DING TOAST BANNER */}
      {activeToastNotif && (
        <div
          onClick={() => {
            setSelectedLevel(activeToastNotif.level);
            setActiveHub('TASKS');
            setUserNotifications(prev =>
              prev.map(n =>
                n.id === activeToastNotif.id
                  ? {
                      ...n,
                      readByUserIds: n.readByUserIds.includes(currentUserId)
                        ? n.readByUserIds
                        : [...n.readByUserIds, currentUserId]
                    }
                  : n
              )
            );
            setActiveToastNotif(null);
          }}
          className="fixed top-3 left-3 right-3 z-50 max-w-md mx-auto bg-gradient-to-r from-[#12161F] via-[#0A0D14] to-[#12161F] border-2 border-[#FFCD00] rounded-2xl p-3.5 shadow-[0_12px_40px_rgba(255,205,0,0.45)] cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-[#FFCD00] text-black flex items-center justify-center flex-shrink-0 mt-0.5">
                <Bell size={18} strokeWidth={2.8} />
              </div>
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-[#FFCD00] text-black">
                    ASSIGNED TO {activeToastNotif.targetLabel}
                  </span>
                  <span className="text-[10px] font-mono font-bold text-[#5EEAD4]">
                    {activeToastNotif.level}
                  </span>
                </div>
                <p className="text-xs font-black text-white uppercase mt-1 leading-snug line-clamp-2">
                  {activeToastNotif.taskText}
                </p>
                <span className="text-[9px] font-bold text-[#A1A1AA] uppercase block mt-0.5">
                  DISPATCHED BY {activeToastNotif.assignedBy} &bull; TAP TO JUMP TO BOARD
                </span>
              </div>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setActiveToastNotif(null);
              }}
              className="text-[#A1A1AA] hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* HUB 1: HOME (LIVE AUDIT FEED + STAGGERED SHIFT SQUAD)     */}
      {/* ========================================================= */}
      {activeHub === 'HOME' && (
        <div className="relative min-h-screen text-white max-w-lg mx-auto">
          <header className="px-5 pt-4 pb-3 bg-[#090B0E] border-b border-white/15">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <TexasSpursHeaderLogo />
                <div>
                  <span className={`text-[10px] font-black tracking-widest uppercase block ${
                    isFiesta ? 'text-[#00B2A9]' : 'text-[#C4CED4]'
                  }`}>
                    FROST BANK CENTER ARENA
                  </span>
                  <span className="text-xl font-black italic tracking-tight text-white uppercase leading-none block mt-0.5">
                    SPURS OPS PULSE
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => (isManager ? setAdminOverrideUnlocked(false) : setShowAdminPinModal(true))}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-black uppercase border transition whitespace-nowrap ${
                    isManager
                      ? 'bg-[#FFCD00]/20 border-[#FFCD00]/70 text-[#FFCD00]'
                      : 'bg-white/5 border-white/15 text-[#A1A1AA] hover:text-white'
                  }`}
                  title={isManager ? 'Manager Admin Active' : 'Unlock Manager PIN'}
                >
                  {isManager ? <Unlock size={12} /> : <Lock size={12} />}
                  {isManager ? 'MGMT' : 'CREW'}
                </button>
                <button
                  onClick={() => setShowNotifDrawer(true)}
                  className="relative p-2 rounded-full bg-white/10 text-white hover:bg-[#FFCD00] hover:text-black transition"
                  title="Assigned Task Alerts"
                  aria-label="Open task assignment alerts"
                >
                  <Bell size={15} />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#EF426F] text-white text-[9px] font-black flex items-center justify-center">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setShowCommsDrawer(true)}
                  className="relative p-2 rounded-full bg-white/10 text-white hover:bg-[#00B2A9] hover:text-black transition"
                  title="Floor Comms Chat"
                >
                  <MessageSquare size={15} />
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#EF426F]" />
                </button>
                <button
                  onClick={() => setAppStage('TROPHY_REVEAL')}
                  title="Replay 3D Trophy & Poster Intro"
                  className="p-2 rounded-full bg-white/10 text-white hover:bg-white hover:text-black transition"
                >
                  <RotateCcw size={15} />
                </button>
                <button
                  onClick={() => setAppStage('ROSTER_CARDS')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/10 border border-[#C4CED4]/60 rounded-full text-[11px] font-black uppercase text-white whitespace-nowrap"
                >
                  <span className="w-2 h-2 rounded-full bg-[#00B2A9]" />
                  {currentUser.name.split(' ')[0]} ({currentUser.shift})
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 bg-black/60 border border-white/10 rounded-xl px-3 py-1.5">
              <span className="text-[10px] font-black uppercase text-[#C4CED4] flex items-center gap-1.5 truncate">
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE' ? 'bg-[#FFCD00]' : 'bg-[#00B2A9]'
                }`} />
                {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)} &middot; {activeWeekStatus}
              </span>
              <button
                onClick={() => setAppTheme(isFiesta ? 'SPURS_SILVER' : 'FIESTA_CLASSIC')}
                className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded border transition whitespace-nowrap flex-shrink-0 ${
                  isFiesta
                    ? 'border-[#EF426F] text-[#FFCD00] bg-[#EF426F]/20'
                    : 'border-[#C4CED4] text-white bg-white/10'
                }`}
              >
                {isFiesta ? 'FIESTA' : 'SILVER'}
              </button>
            </div>
          </header>

          <div className="px-4 pt-4 pb-24 space-y-3.5">
            {/* MANAGEMENT LIVE FEED / AUDIT LOG BANNER AT TOP OF HOME HUB */}
            <ManagementLiveFeedBanner auditLog={auditLog} />

            {/* STAGGERED SHIFT SQUAD SECTION */}
            <div className="flex justify-between items-end pt-1">
              <div>
                <h2 className="text-lg font-black uppercase tracking-tight text-white leading-none">
                  CREW CHECK-INS &amp; ACTIVE SQUAD
                </h2>
                <span className={`text-[10px] font-bold uppercase tracking-wider ${
                  activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE' ? 'text-[#FFCD00]' : 'text-[#5EEAD4]'
                }`}>
                  {activeWeekStatus} &middot; LEADS: {currentEvent.leads}
                </span>
              </div>
              <button
                onClick={() => openManagerModal('SCHEDULE_EDITOR')}
                className="text-[10px] font-black uppercase px-2.5 py-1.5 rounded-lg bg-[#FFCD00]/15 border border-[#FFCD00]/50 text-[#FFCD00] hover:bg-[#FFCD00] hover:text-black transition whitespace-nowrap flex-shrink-0 inline-flex items-center gap-1"
              >
                <Clock size={12} /> 2-WK SHIFTS
              </button>
            </div>

            {/* 1. MORNING SHIFT CARD */}
            <div className="rounded-2xl bg-gradient-to-br from-[#0A1318] via-[#090B0E] to-[#0A0C10] border-2 border-[#00B2A9]/75 p-4 shadow-[0_0_25px_rgba(0,178,169,0.2)]">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-base font-black text-white uppercase leading-none">MORNING SHIFT</h3>
                  <span className="text-xs font-mono font-bold text-[#5EEAD4]">(3:30 AM - 12:00 PM) &middot; {morningCrew.length} CREW</span>
                </div>
                <button
                  onClick={() => handleCrewCheckIn(currentUser.id, 'AM')}
                  className="px-3 py-1 rounded-lg bg-[#00B2A9]/25 border border-[#00B2A9] text-white text-[10px] font-black uppercase tracking-wider hover:bg-[#00B2A9] hover:text-black transition whitespace-nowrap"
                >
                  {currentUser.shift === 'AM' && currentUser.isOnFloor ? 'CHECKED IN' : 'CHECK IN AM'}
                </button>
              </div>

              <div className="space-y-2">
                {morningCrew.slice(0, 5).map(member => (
                  <div key={member.id} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`h-7 w-7 rounded-full flex items-center justify-center font-black text-xs border flex-shrink-0 ${
                        member.isOnFloor ? 'bg-[#00B2A9]/25 border-[#00B2A9] text-white' : 'bg-white/5 border-white/15 text-neutral-400'
                      }`}>
                        {member.name[0]}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-black text-white uppercase block truncate">
                          {member.name}{' '}
                          <span className={member.isOnFloor ? 'text-[#5EEAD4] font-bold' : 'text-neutral-400 font-normal'}>
                            ({member.role === 'LEAD' ? 'Lead - ' : ''}{member.isOnFloor ? 'In' : 'Sched'})
                          </span>
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#A1A1AA] block">{member.callTime}</span>
                      </div>
                    </div>
                    {(isManager || member.id === currentUser.id) && (
                      <button
                        onClick={() => toggleMemberCheckInStatus(member.id)}
                        className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-white hover:bg-white hover:text-black transition whitespace-nowrap flex-shrink-0"
                      >
                        {member.isOnFloor ? 'OUT' : 'CHECK IN'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 2. MID-DAY SHIFT CARD */}
            <div className="rounded-2xl bg-gradient-to-br from-[#241E05] via-[#12110B] to-[#0A0C10] border-2 border-[#FFCD00]/75 p-4 shadow-[0_0_25px_rgba(255,205,0,0.18)]">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-base font-black text-white uppercase leading-none">MID-DAY SHIFT</h3>
                  <span className="text-xs font-mono font-bold text-[#FFCD00]">(11:00 AM - 7:00 PM) &middot; {midCrew.length} CREW</span>
                </div>
                <button
                  onClick={() => handleCrewCheckIn(currentUser.id, 'MID')}
                  className="px-3 py-1 rounded-lg bg-[#FFCD00]/20 border border-[#FFCD00] text-[#FFCD00] text-[10px] font-black uppercase tracking-wider hover:bg-[#FFCD00] hover:text-black transition whitespace-nowrap"
                >
                  CREW CHECK-IN / JOIN
                </button>
              </div>

              <div className="space-y-2">
                {midCrew.slice(0, 5).map(member => (
                  <div key={member.id} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`h-7 w-7 rounded-full flex items-center justify-center font-black text-xs border flex-shrink-0 ${
                        member.isOnFloor ? 'bg-[#FFCD00]/20 border-[#FFCD00] text-[#FFCD00]' : 'bg-white/5 border-white/15 text-neutral-400'
                      }`}>
                        {member.name[0]}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-black text-white uppercase block truncate">
                          {member.name}{' '}
                          <span className={member.isOnFloor ? 'text-[#5EEAD4] font-bold' : 'text-[#FFCD00]/80 font-normal'}>
                            ({member.isOnFloor ? 'In' : 'Sched'})
                          </span>
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#A1A1AA] block">{member.callTime}</span>
                      </div>
                    </div>
                    {(isManager || member.id === currentUser.id) && (
                      <button
                        onClick={() => toggleMemberCheckInStatus(member.id)}
                        className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-white hover:bg-white hover:text-black transition whitespace-nowrap flex-shrink-0"
                      >
                        {member.isOnFloor ? 'OUT' : 'CHECK IN'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 3. EVENT SHIFT CARD */}
            <div className="rounded-2xl bg-[#0A0C10] border border-[#EF426F]/50 p-4">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-base font-black text-white uppercase leading-none">EVENT SHIFT</h3>
                  <span className="text-xs font-mono font-bold text-[#EF426F]">(5:00 PM - 12:30 AM) &middot; {eventCrew.length} CREW</span>
                </div>
                <button
                  onClick={() => handleCrewCheckIn(currentUser.id, 'EVENT')}
                  className="px-3 py-1 rounded-lg bg-[#EF426F]/20 border border-[#EF426F] text-white text-[10px] font-black uppercase tracking-wider hover:bg-[#EF426F] transition whitespace-nowrap"
                >
                  {currentUser.shift === 'EVENT' && currentUser.isOnFloor ? 'CHECKED IN' : 'CHECK IN EVENT'}
                </button>
              </div>

              <div className="space-y-2">
                {eventCrew.slice(0, 5).map(member => (
                  <div key={member.id} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`h-7 w-7 rounded-full flex items-center justify-center font-black text-xs border flex-shrink-0 ${
                        member.isOnFloor ? 'bg-[#EF426F]/25 border-[#EF426F] text-white' : 'bg-white/5 border-white/15 text-neutral-400'
                      }`}>
                        {member.name[0]}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-black text-white uppercase block truncate">
                          {member.name}{' '}
                          {member.isOnFloor && <span className="text-[#5EEAD4] font-bold">(In)</span>}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#A1A1AA] block">{member.callTime}</span>
                      </div>
                    </div>
                    {(isManager || member.id === currentUser.id) && (
                      <button
                        onClick={() => toggleMemberCheckInStatus(member.id)}
                        className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-white hover:bg-white hover:text-black transition whitespace-nowrap flex-shrink-0"
                      >
                        {member.isOnFloor ? 'OUT' : 'CHECK IN'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 4. CALL-INS & OFF TODAY TRACKER CARD */}
            <div className="rounded-2xl bg-[#11080B] border border-[#EF426F]/45 p-4">
              <div className="flex justify-between items-center mb-3 gap-2">
                <div>
                  <h3 className="text-sm font-black text-white uppercase leading-none flex items-center gap-1.5">
                    <PhoneOff size={14} className="text-[#EF426F]" /> CALL-INS &amp; OFF TODAY ({offAndCallInCrew.length})
                  </h3>
                  <span className="text-[10px] font-bold text-[#A1A1AA] uppercase block mt-1">
                    {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)} ATTENDANCE OVERRIDES
                  </span>
                </div>
                <button
                  onClick={() => openManagerModal('SUB')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#EF426F]/20 border border-[#EF426F]/60 text-[#FDA4AF] hover:bg-[#EF426F] hover:text-white text-[10px] font-black uppercase transition whitespace-nowrap"
                >
                  + LOG CALL-IN / SUB
                </button>
              </div>

              {offAndCallInCrew.length === 0 ? (
                <p className="text-[11px] font-bold text-[#71717A] uppercase">
                  FULL CREW SCHEDULED — NO CALL-INS OR OFF MARKERS TODAY
                </p>
              ) : (
                <div className="space-y-2">
                  {offAndCallInCrew.map(member => (
                    <div key={member.id} className="flex items-center justify-between gap-2 bg-black/50 border border-white/10 rounded-xl px-3 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-white uppercase">{member.name}</span>
                          <span className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${
                            member.isCallInOut || member.shift === 'CALL-IN'
                              ? 'bg-[#EF426F]/25 text-[#FDA4AF]'
                              : 'bg-white/10 text-[#A1A1AA]'
                          }`}>
                            {member.isCallInOut || member.shift === 'CALL-IN' ? 'CALL-IN OUT' : 'OFF TODAY'}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[#A1A1AA] block truncate">
                          {member.callTime}
                        </span>
                      </div>
                      {isManager && (
                        <button
                          onClick={() => handleUpdateMemberScheduleForDate(member.id, 'AM', DEFAULT_CALL_TIMES.AM, false)}
                          className="text-[9px] font-black uppercase px-2.5 py-1 rounded-lg bg-white/10 hover:bg-[#00B2A9] hover:text-black text-white transition whitespace-nowrap flex-shrink-0"
                        >
                          RESTORE SHIFT
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* TEAM STATS & ACTIVE BOARD FOOTER CARD */}
            <div
              onClick={() => setActiveHub('TASKS')}
              className="rounded-2xl bg-[#0A0C10] border border-white/25 p-4 cursor-pointer hover:border-white transition"
            >
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-black uppercase tracking-wider text-white">
                  TEAM STATS &amp; ACTIVE BOARD
                </span>
                <ChevronRight size={16} className="text-[#C4CED4]" />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center divide-x divide-white/15">
                <div>
                  <span className="text-2xl font-black text-white block leading-none">{onFloorSquad.length}</span>
                  <span className="text-[9px] font-bold text-[#C4CED4] uppercase mt-1 block">CHECKED IN</span>
                </div>
                <div>
                  <span className="text-2xl font-black text-[#FFCD00] block leading-none">{progressPct}% FG</span>
                  <span className="text-[9px] font-bold text-[#C4CED4] uppercase mt-1 block">
                    TASKS: {completedCount}/{totalCount}
                  </span>
                </div>
                <div>
                  <span className="text-2xl font-black text-white font-mono block leading-none">{shotClockSeconds}s</span>
                  <span className="text-[9px] font-bold text-[#C4CED4] uppercase mt-1 block">SHOT CLOCK</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* HUB 2: SCHEDULE (12-MONTH CALENDAR & 2-WK SHIFT SCHEDULE) */}
      {/* ========================================================= */}
      {activeHub === 'SCHEDULE' && (
        <div className="p-4 max-w-lg mx-auto pb-24">
          <div className="flex items-center justify-between mb-3.5 bg-[#0A0C10] border-2 border-[#C4CED4]/40 p-3.5 rounded-2xl">
            <button
              onClick={() => {
                if (selectedMonth === 0) {
                  setSelectedMonth(11);
                  setSelectedYear(selectedYear - 1);
                } else {
                  setSelectedMonth(selectedMonth - 1);
                }
              }}
              className="p-2 rounded-xl bg-white/10 hover:bg-white hover:text-black transition"
            >
              <ChevronLeft size={20} />
            </button>

            <div className="text-center">
              <span className="text-[11px] font-black tracking-widest text-[#C4CED4] uppercase block">
                FROST BANK CENTER SCHEDULE
              </span>
              <h2 className="text-2xl font-black tracking-tight text-white uppercase">
                {MONTH_NAMES[selectedMonth]} {selectedYear}
              </h2>
            </div>

            <button
              onClick={() => {
                if (selectedMonth === 11) {
                  setSelectedMonth(0);
                  setSelectedYear(selectedYear + 1);
                } else {
                  setSelectedMonth(selectedMonth + 1);
                }
              }}
              className="p-2 rounded-xl bg-white/10 hover:bg-white hover:text-black transition"
            >
              <ChevronRight size={20} />
            </button>
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
            <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border whitespace-nowrap ${
              activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE'
                ? 'bg-[#FFCD00]/15 border-[#FFCD00]/60 text-[#FFCD00]'
                : 'bg-[#00B2A9]/15 border-[#00B2A9]/60 text-[#5EEAD4]'
            }`}>
              {activeWeekStatus}
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => openManagerModal('SCHEDULE_EDITOR')}
                className="px-3 py-2 rounded-xl text-[11px] font-black uppercase flex items-center gap-1.5 bg-[#FFCD00] text-black shadow-md whitespace-nowrap active:scale-95 transition"
              >
                {!isManager && <Lock size={13} />}
                <Clock size={14} strokeWidth={2.5} /> SHIFT SCHEDULE (2-WK)
              </button>
              <button
                onClick={() => (isManager ? setShowAddEventModal(true) : setShowAdminPinModal(true))}
                className="px-3 py-2 rounded-xl text-[11px] font-black uppercase flex items-center gap-1 bg-white text-black shadow-md whitespace-nowrap"
              >
                <Plus size={14} strokeWidth={3} /> EVENT
              </button>
            </div>
          </div>

          <div className="bg-[#090B0E] border border-white/15 rounded-2xl p-2.5 mb-4 shadow-xl">
            <div className="grid grid-cols-7 text-center mb-2">
              {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(d => (
                <span key={d} className="text-[11px] font-black text-[#71717A] tracking-wider">{d}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {Array.from({ length: firstDayOfMonthIndex }).map((_, i) => (
                <div key={`empty-${i}`} className="h-16 rounded-lg bg-transparent" />
              ))}

              {Array.from({ length: daysInCurrentMonth }).map((_, i) => {
                const dayNum = i + 1;
                const dateKey = `${selectedYear}-${selectedMonth}-${dayNum}`;
                const eventInfo = eventsDatabase[dateKey];
                const isSelected = selectedDay === dayNum;
                const dayWeekStatus = getWeekStatusForDate(dateKey, dayNum);
                const isDayDraft = dayWeekStatus === 'WEEK 2: DRAFT SCHEDULE';

                return (
                  <button
                    key={dayNum}
                    onClick={() => setSelectedDay(dayNum)}
                    className={`h-20 rounded-xl border flex flex-col items-center justify-between p-1 transition-all ${
                      isSelected
                        ? 'bg-gradient-to-br from-white via-[#C4CED4] to-white text-black border-white shadow-[0_0_20px_rgba(196,206,212,0.5)] scale-105 z-10'
                        : eventInfo
                        ? 'bg-[#12151C] border-[#C4CED4]/35 text-white hover:border-white'
                        : 'bg-black/40 border-white/5 text-[#55555C]'
                    }`}
                  >
                    <div className="flex justify-between w-full px-0.5 items-center">
                      <span className="text-[11px] font-black leading-none">{dayNum}</span>
                      {eventInfo ? (
                        <span className={`text-[7px] font-black px-1 rounded uppercase ${
                          isDayDraft
                            ? 'bg-[#FFCD00] text-black'
                            : eventInfo.isHome
                            ? 'bg-[#00B2A9] text-black'
                            : 'bg-white/20 text-white'
                        }`}>
                          {isDayDraft ? 'DRFT' : 'FNL'}
                        </span>
                      ) : isDayDraft ? (
                        <span className="text-[7px] font-black text-[#FFCD00]/75">DRFT</span>
                      ) : null}
                    </div>

                    {eventInfo ? (
                      <div className="flex flex-col items-center justify-center my-auto">
                        <span className={`text-[9px] font-black uppercase tracking-tight leading-none px-1 py-0.5 rounded ${
                          eventInfo.config === 'CUP COURT'
                            ? 'bg-black text-[#FFCD00] border border-[#FFCD00]/40'
                            : isSelected ? 'text-black' : 'text-white'
                        }`}>
                          {eventInfo.opponent || eventInfo.config}
                        </span>
                        <span className={`text-[9px] font-bold mt-1 ${isSelected ? 'text-black' : 'text-[#A1A1AA]'}`}>
                          {eventInfo.tasks.length} TSK
                        </span>
                      </div>
                    ) : (
                      <div className="h-6" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#0A0C10] border-2 border-[#C4CED4]/50 rounded-2xl p-5 shadow-xl mb-4">
            <div className="flex justify-between items-center gap-2 mb-1">
              <span className="text-xs font-black tracking-widest uppercase block text-[#C4CED4]">
                {selectedDay} {MONTH_NAMES[selectedMonth]} {selectedYear}
              </span>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border whitespace-nowrap ${
                activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE'
                  ? 'bg-[#FFCD00]/20 border-[#FFCD00] text-[#FFCD00]'
                  : 'bg-[#00B2A9]/20 border-[#00B2A9] text-[#5EEAD4]'
              }`}>
                {activeWeekStatus}
              </span>
            </div>
            <h3 className="text-xl font-black tracking-tight text-white uppercase mt-0.5">
              {currentEvent.title}
            </h3>
            <p className="text-xs font-bold text-[#A1A1AA] uppercase mt-1">
              LEADS: {currentEvent.leads}
            </p>

            <div className="flex gap-2.5 mt-4">
              <button
                onClick={() => openManagerModal('DISPATCH')}
                className="flex-1 py-3.5 bg-[#161920] hover:bg-[#222630] text-white border border-white/20 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition whitespace-nowrap"
              >
                <UploadCloud size={18} /> PRESETS / BRIEF
              </button>
              <button
                onClick={() => setActiveHub('TASKS')}
                className="flex-1 py-3.5 bg-white text-black font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition whitespace-nowrap"
              >
                TASK HUD ({dayTasks.length}) <ArrowRight size={18} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* HUB 3: TASK HUD · 3D WEBGL HOOP & ACTIVE SQUAD BOARD      */}
      {/* ========================================================= */}
      {activeHub === 'TASKS' && (
        <div className="max-w-lg mx-auto">
          <header className="sticky top-0 z-40 bg-[#030406]/95 border-b border-white/15 px-4 pt-3 pb-2.5">

            <div className="flex justify-between items-center mb-2">
              <div className="flex items-center gap-2">
                <TexasSpursHeaderLogo />
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-white block leading-none">
                    FROST BANK CENTER ARENA
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#C4CED4] block mt-0.5">
                    ARENA SPURS OPS PULSE
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setShowNotifDrawer(true)}
                  className="relative p-1.5 rounded-lg bg-white/5 border border-white/15 text-[#FFCD00] hover:bg-[#FFCD00] hover:text-black transition"
                  title="Assigned Task Alerts"
                  aria-label="Open task assignment alerts"
                >
                  <Bell size={14} />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#EF426F] text-white text-[9px] font-black flex items-center justify-center">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setShowCommsDrawer(true)}
                  className="relative px-2.5 py-1 rounded-lg bg-[#00B2A9]/20 border border-[#00B2A9]/70 text-white text-[10px] font-black uppercase flex items-center gap-1 whitespace-nowrap"
                >
                  <MessageSquare size={12} className="text-[#5EEAD4]" /> COMMS
                </button>
                <button
                  onClick={() => setAudioEnabled(!audioEnabled)}
                  className="p-1.5 rounded-lg bg-white/5 border border-white/15 text-[#C4CED4] hover:text-white"
                  aria-label="Toggle Sound"
                >
                  {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                </button>
                <button
                  onClick={() => setAppStage('ROSTER_CARDS')}
                  className="px-2.5 py-1 rounded-lg bg-white/10 border border-[#C4CED4]/60 text-white text-[10px] font-black uppercase whitespace-nowrap"
                >
                  {currentUser.name.split(' ')[0]} &middot; {currentUser.shift}
                </button>
              </div>
            </div>

            <div className="flex justify-between items-center gap-2 mb-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#C4CED4] truncate">
                TASK HUD &middot; {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)}
              </span>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border whitespace-nowrap ${
                activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE'
                  ? 'bg-[#FFCD00]/15 border-[#FFCD00]/60 text-[#FFCD00]'
                  : 'bg-[#00B2A9]/15 border-[#00B2A9]/60 text-[#5EEAD4]'
              }`}>
                {activeWeekStatus}
              </span>
            </div>

            {/* 3-COLUMN REAL-TIME 3D WEBGL BACKBOARD & SHOT CLOCK CARD */}
            <div className="relative bg-gradient-to-b from-[#12151C] via-[#090B0E] to-[#050608] border border-[#C4CED4]/35 rounded-2xl p-3 shadow-2xl mb-2.5">
              <div className="grid grid-cols-12 gap-2 items-center">

                <div className="col-span-3 text-left">
                  <span className="text-[8px] font-black uppercase tracking-wider text-[#A1A1AA] block">
                    CHECKED IN:
                  </span>
                  <span className="text-base font-black text-white block mt-0.5 leading-none">
                    {onFloorSquad.length} CREW
                  </span>
                </div>

                <div className="col-span-6 flex flex-col items-center">
                  <div className="w-full text-center mb-0.5">
                    <span className="text-[8px] font-black uppercase tracking-wider text-[#00B2A9] block">
                      TEAM PROGRESS:
                    </span>
                    <span className="text-xs font-black text-white tracking-tight block">
                      {progressPct}% FG ({completedCount}/{totalCount} BUCKETS)
                    </span>
                  </div>
                  <div
                    ref={hoopThreeRef}
                    className="w-full h-28 rounded-xl overflow-hidden bg-black/60 border border-white/15"
                  />
                </div>

                <div className="col-span-3 flex flex-col items-end">
                  <span className="text-[8px] font-black uppercase tracking-wider text-[#A1A1AA] block mb-1">
                    SHOT CLOCK:
                  </span>
                  <div className="bg-black border border-[#C4CED4]/40 rounded-lg px-2.5 py-1.5 shadow-inner">
                    <span className="font-mono text-lg font-black text-[#FFCD00] drop-shadow-[0_0_8px_rgba(255,205,0,0.6)] leading-none">
                      {String(shotClockSeconds).padStart(2, '0')}s
                    </span>
                  </div>
                </div>
              </div>

              {/* LIVE STAGGERED SHIFT CREW CHECK-IN RIBBON */}
              <div className="mt-2.5 pt-2.5 border-t border-white/10">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[9px] font-black uppercase tracking-wider text-[#A1A1AA]">
                    STAGGERED SHIFT SQUAD
                  </span>
                  <span className="text-[9px] font-black uppercase text-[#5EEAD4] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00B2A9]" />
                    CHECKED IN ({onFloorSquad.length})
                  </span>
                </div>

                <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-0.5">
                  {onFloorSquad.map(member => (
                    <div
                      key={member.id}
                      onClick={() => {
                        setCurrentUserId(member.id);
                        playSound('click');
                      }}
                      className={`flex items-center gap-2 flex-shrink-0 px-2 py-1 rounded-xl border cursor-pointer transition ${
                        member.id === currentUserId
                          ? 'bg-white/15 border-white'
                          : 'bg-black/50 border-white/10 hover:border-white/30'
                      }`}
                    >
                      <div className={`h-7 w-7 rounded-full flex items-center justify-center font-black text-[11px] border ${
                        member.shift === 'AM'
                          ? 'bg-[#00B2A9]/25 border-[#00B2A9] text-white'
                          : member.shift === 'MID'
                          ? 'bg-[#FFCD00]/20 border-[#FFCD00] text-[#FFCD00]'
                          : 'bg-[#EF426F]/25 border-[#EF426F] text-white'
                      }`}>
                        {member.name[0]}
                      </div>
                      <div className="leading-tight">
                        <span className="text-[10px] font-black text-white uppercase block">
                          {member.name.split(' ')[0]} {member.name.split(' ')[1]?.[0]}.
                        </span>
                        <span className={`text-[9px] font-bold block ${
                          member.shift === 'AM' ? 'text-[#5EEAD4]' : member.shift === 'MID' ? 'text-[#FFCD00]' : 'text-[#EF426F]'
                        }`}>
                          Checked In &middot; {member.shift}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 5 Official Spurs Arena Levels + Hot Sheet */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {(['EVENT LEVEL', 'CHARTER', 'PLAZA', 'TERRACE', 'BALCONY', 'HOT SHEET'] as ArenaLevel[]).map(level => (
                <button
                  key={level}
                  onClick={() => setSelectedLevel(level)}
                  className={`flex-1 py-2 px-3 rounded-full text-[10px] font-black tracking-wider transition-all whitespace-nowrap uppercase border ${
                    selectedLevel === level
                      ? 'bg-white text-black border-white shadow-md'
                      : 'bg-[#12151C] text-[#A1A1AA] border-white/10 hover:text-white'
                  }`}
                >
                  {level === 'HOT SHEET' ? '🔥 HOT SHEET' : level}
                </button>
              ))}
            </div>

            {/* Department Split Filter */}
            <div className="flex gap-1.5 mt-2">
              {(['ALL', 'ARENA OPS', 'GREG / FURNITURE'] as const).map(dept => (
                <button
                  key={dept}
                  onClick={() => setDeptFilter(dept)}
                  className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition whitespace-nowrap ${
                    deptFilter === dept
                      ? 'bg-[#C4CED4] text-black border-white'
                      : 'bg-black/50 text-[#A1A1AA] border-white/10 hover:text-white'
                  }`}
                >
                  {dept === 'ALL' ? 'ALL CREWS' : dept}
                </button>
              ))}
            </div>
          </header>

          {/* Task List */}
          <main className="p-4 space-y-3.5">
            {filteredTasks.length === 0 ? (
              <div className="bg-[#0A0C10] border-2 border-dashed border-white/15 rounded-2xl p-8 text-center">
                <span className="text-sm font-black uppercase tracking-wider text-[#71717A] block mb-3">
                  NO TASKS LOGGED FOR {selectedLevel} ({deptFilter})
                </span>
                <button
                  onClick={() => {
                    setDispatchTab('PRESETS');
                    openManagerModal('DISPATCH');
                  }}
                  className="px-5 py-3 bg-white text-black font-black text-xs uppercase rounded-xl shadow-lg whitespace-nowrap"
                >
                  {isManager ? 'LOAD PRESET OR BRIEF' : 'MANAGER DISPATCH (PIN)'}
                </button>
              </div>
            ) : (
              filteredTasks.map(task => (
                <div
                  key={task.id}
                  className={`relative rounded-2xl border p-4 transition-all duration-200 shadow-lg ${
                    task.status === 'cancelled'
                      ? 'bg-[#090B0E]/80 border-white/10 opacity-75'
                      : task.status === 'completed'
                      ? 'bg-[#0A1318] border-[#00B2A9]/80'
                      : task.status === 'missed'
                      ? 'bg-[#290B14] border-[#EF426F]/80'
                      : 'bg-[#0D1016] border-[#C4CED4]/25 hover:border-white/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border flex items-center gap-1 whitespace-nowrap ${
                        task.dept === 'GREG / FURNITURE'
                          ? 'bg-[#EF426F]/20 text-white border-[#EF426F]/60'
                          : 'bg-[#00B2A9]/20 text-[#5EEAD4] border-[#00B2A9]/60'
                      }`}>
                        {task.dept === 'GREG / FURNITURE' ? <Sofa size={10} /> : <Wrench size={10} />}
                        {task.dept}
                      </span>

                      {task.roomTag && (
                        <span className="text-[10px] font-black text-[#C4CED4] uppercase tracking-wider">
                          {task.roomTag}
                        </span>
                      )}
                    </div>

                    {isManager && (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => openEditTaskModal(task)}
                          title="Edit Task / Qty"
                          className="p-1 text-[#71717A] hover:text-white transition"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          onClick={() => toggleStrikeTask(task)}
                          title="Strike-Through / Cancel"
                          className={`p-1 transition ${
                            task.status === 'cancelled' ? 'text-[#EF426F]' : 'text-[#71717A] hover:text-[#EF426F]'
                          }`}
                        >
                          <Strikethrough size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className={`text-sm sm:text-base font-black uppercase tracking-tight leading-snug mb-3 ${
                    task.status === 'cancelled'
                      ? 'line-through text-neutral-500 decoration-2 decoration-[#EF426F]'
                      : task.status === 'completed'
                      ? 'line-through text-[#5EEAD4]'
                      : task.status === 'missed'
                      ? 'text-[#FDA4AF]'
                      : 'text-white'
                  }`}>
                    {task.text}
                  </p>

                  {task.modNote && (
                    <div className="mb-3">
                      <span className="inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#EF426F]/20 text-white border border-[#EF426F]/50">
                        {task.modNote}
                      </span>
                    </div>
                  )}

                  {task.status !== 'cancelled' && (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        {task.assignedTo ? (
                          <div className="flex items-center gap-2">
                            <div className="h-6 w-6 rounded-full bg-white/15 border border-[#C4CED4] text-white flex items-center justify-center font-black text-[10px]">
                              {task.assignedTo[0]}
                            </div>
                            <span className="text-[11px] font-black text-[#A1A1AA] uppercase">
                              CLAIMED BY <span className="text-white">{task.assignedTo}</span>{' '}
                              {task.assignedShift && `(${task.assignedShift} SHIFT)`}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] font-bold text-[#71717A] uppercase">
                            UNCLAIMED &middot; ANY CHECKED-IN CREW
                          </span>
                        )}

                        {task.status === 'open' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleAssignTask(task, currentUser, false)}
                              className="px-3.5 py-1.5 bg-white hover:bg-[#C4CED4] text-black font-black text-[11px] uppercase rounded-lg shadow-md active:scale-95 transition whitespace-nowrap"
                            >
                              CLAIM TASK
                            </button>
                            {isManager && (
                              <button
                                onClick={() => {
                                  setActiveAssignTask(task);
                                  setShowAssignModal(true);
                                }}
                                className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white font-black text-[11px] uppercase rounded-lg border border-white/15 whitespace-nowrap"
                              >
                                ASSIGN
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                        <button
                          onClick={() => markSwish(task)}
                          className="py-2.5 px-3 rounded-xl bg-[#00B2A9]/20 hover:bg-[#00B2A9]/35 border border-[#00B2A9] text-white font-black text-xs uppercase flex items-center justify-center gap-1.5 transition active:scale-95 whitespace-nowrap"
                        >
                          <CheckCircle2 size={15} className="text-[#5EEAD4]" /> SWISH (COMPLETE)
                        </button>
                        <button
                          onClick={() => markClank(task)}
                          className="py-2.5 px-3 rounded-xl bg-[#EF426F]/15 hover:bg-[#EF426F]/25 border border-[#EF426F]/60 text-white font-black text-xs uppercase flex items-center justify-center gap-1.5 transition active:scale-95 whitespace-nowrap"
                        >
                          <AlertOctagon size={15} className="text-[#EF426F]" /> CLANK (BLOCKED)
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </main>
        </div>
      )}

      {/* ========================================================= */}
      {/* HUB 4: ROSTER (PERSONNEL, SHIFT BLOCKS & CALL-IN SUBS)    */}
      {/* ========================================================= */}
      {activeHub === 'ROSTER' && (
        <div className="p-4 max-w-lg mx-auto pb-24">
          <div className="flex justify-between items-center mb-3 gap-2">
            <div>
              <span className="text-[10px] font-black text-[#C4CED4] uppercase tracking-widest block">
                {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)} &middot; {activeWeekStatus}
              </span>
              <h2 className="text-2xl font-black italic text-white uppercase">FULL MASTER ROSTER</h2>
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => {
                  handleRosterSearchChange('');
                  setAppStage('ROSTER_CARDS');
                }}
                className="px-3 py-2 bg-white/10 text-white font-black text-xs uppercase rounded-xl border border-white/20 whitespace-nowrap"
              >
                CARDS
              </button>
              <button
                onClick={() => openManagerModal('SUB')}
                className="px-3 py-2 bg-white text-black font-black text-xs uppercase rounded-xl flex items-center gap-1 shadow-md active:scale-95 whitespace-nowrap"
              >
                <UserPlus size={15} strokeWidth={3} /> CALL-IN / SUB
              </button>
            </div>
          </div>

          <div className="relative flex items-center rounded-xl bg-[#0A0C10] border border-[#C4CED4]/35 focus-within:border-white px-3 py-2.5 mb-4 transition">
            <Search size={15} className="text-[#C4CED4] flex-shrink-0 mr-2.5" />
            <input
              type="text"
              value={rosterSearchQuery}
              onChange={(e) => handleRosterSearchChange(e.target.value)}
              placeholder="Search master roster by name, role, or call time..."
              aria-label="Search full master roster"
              className="w-full bg-transparent text-xs font-bold text-white placeholder-[#71717A] focus:outline-none"
            />
            {rosterSearchQuery && (
              <button
                type="button"
                onClick={() => handleRosterSearchChange('')}
                aria-label="Clear master roster search"
                className="p-1 rounded-lg bg-white/10 hover:bg-white hover:text-black text-[#E2E8F0] transition ml-2"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="space-y-4">
            {(['LEADS', 'CREW', 'SPECIALTY'] as const).map(cat => {
              const catMembers = filteredRoster.filter(m => m.category === cat);
              if (catMembers.length === 0) return null;
              return (
                <div key={cat}>
                  <span className="text-xs font-black text-[#C4CED4] tracking-wider uppercase block mb-2">
                    {cat === 'LEADS' ? 'OPERATIONS LEADS' : cat === 'CREW' ? 'OPERATIONS CREW' : 'RIGGING, FURNITURE & MANAGEMENT'}
                  </span>
                  <div className="space-y-2">
                    {catMembers.map(member => (
                      <div key={member.id} className="p-3.5 bg-[#0A0C10] border border-white/15 rounded-xl flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-black text-white">{member.name}</span>
                            {userNotifications.some(n => n.targetUserId === member.id && !n.readByUserIds.includes(member.id)) && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-[#FFCD00] text-black">
                                ALERT
                              </span>
                            )}
                            {(member.isCallInOut || member.shift === 'CALL-IN') && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-[#EF426F]/30 text-[#FDA4AF]">
                                CALL-IN OUT
                              </span>
                            )}
                            {member.shift === 'OFF' && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-white/10 text-[#A1A1AA]">
                                OFF TODAY
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono font-bold text-[#A1A1AA] uppercase block truncate">
                            {member.role} &middot; {member.callTime}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {isManager && !member.isCallInOut && member.shift !== 'CALL-IN' && (
                            <button
                              onClick={() =>
                                handleUpdateMemberScheduleForDate(
                                  member.id,
                                  'CALL-IN',
                                  'CALL-IN OUT TODAY',
                                  true
                                )
                              }
                              title="Mark Call-In Out"
                              className="text-[9px] font-black uppercase px-2 py-1.5 rounded-lg bg-[#EF426F]/15 border border-[#EF426F]/50 text-[#FDA4AF] hover:bg-[#EF426F] hover:text-white transition whitespace-nowrap"
                            >
                              CALL-IN
                            </button>
                          )}
                          {(isManager || member.id === currentUser.id) && (
                            <button
                              onClick={() => toggleMemberCheckInStatus(member.id)}
                              className={`text-[10px] font-black uppercase px-3 py-1.5 rounded-lg border transition whitespace-nowrap ${
                                member.isOnFloor
                                  ? 'bg-[#00B2A9]/25 border-[#00B2A9] text-white'
                                  : 'bg-white/5 border-white/15 text-[#71717A] hover:text-white'
                              }`}
                            >
                              {member.isOnFloor ? 'CHECKED IN' : 'CHECK IN'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {filteredRoster.length === 0 && (
              <div className="p-6 bg-[#0A0C10] border border-dashed border-[#C4CED4]/35 rounded-xl text-center">
                <p className="text-xs font-black uppercase text-white mb-2">
                  No crew match "{rosterSearchQuery}"
                </p>
                <button
                  type="button"
                  onClick={() => handleRosterSearchChange('')}
                  className="px-4 py-2 rounded-lg bg-white text-black text-[11px] font-black uppercase hover:bg-[#C4CED4] transition"
                >
                  Reset Filter
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* PERSISTENT BOTTOM NAVIGATION DOCK                         */}
      {/* ========================================================= */}
      <footer className="fixed bottom-0 left-0 right-0 z-40 bg-[#030406]/95 border-t border-white/15 px-4 py-2.5 backdrop-blur-md">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <button
            onClick={() => setActiveHub('HOME')}
            className={`flex flex-col items-center gap-1 ${activeHub === 'HOME' ? 'text-[#00B2A9]' : 'text-[#71717A]'}`}
          >
            <Home size={20} />
            <span className="text-[10px] font-black tracking-widest uppercase">HOME</span>
          </button>

          <button
            onClick={() => setActiveHub('SCHEDULE')}
            className={`flex flex-col items-center gap-1 ${activeHub === 'SCHEDULE' ? 'text-white' : 'text-[#71717A]'}`}
          >
            <CalendarIcon size={20} />
            <span className="text-[10px] font-black tracking-widest uppercase">SCHEDULE</span>
          </button>

          <button
            onClick={() => setActiveHub('TASKS')}
            className={`flex flex-col items-center gap-1 px-4 py-1.5 rounded-xl border transition ${
              activeHub === 'TASKS'
                ? 'bg-white/15 border-white text-white shadow-[0_0_15px_rgba(255,255,255,0.25)]'
                : 'border-transparent text-[#71717A]'
            }`}
          >
            <Sparkles size={20} />
            <span className="text-[10px] font-black tracking-widest uppercase whitespace-nowrap">TASK HUD</span>
          </button>

          <button
            onClick={() => setActiveHub('ROSTER')}
            className={`flex flex-col items-center gap-1 ${activeHub === 'ROSTER' ? 'text-white' : 'text-[#71717A]'}`}
          >
            <Users size={20} />
            <span className="text-[10px] font-black tracking-widest uppercase">ROSTER</span>
          </button>

          {isManager ? (
            <button
              onClick={() => openManagerModal('DISPATCH')}
              className="flex flex-col items-center gap-1 text-[#FFCD00] hover:text-white"
            >
              <UploadCloud size={20} />
              <span className="text-[10px] font-black tracking-widest uppercase">DISPATCH</span>
            </button>
          ) : (
            <button
              onClick={() => openManagerModal('DISPATCH')}
              className="flex flex-col items-center gap-1 text-[#71717A] hover:text-white"
              title="Unlock Manager Dispatch"
            >
              <Lock size={20} />
              <span className="text-[10px] font-black tracking-widest uppercase">ADMIN</span>
            </button>
          )}
        </div>
      </footer>

      {/* ========================================================================= */}
      {/* SLIDE-UP SHIFT FLOOR COMMS DRAWER                                         */}
      {/* ========================================================================= */}
      {showCommsDrawer && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-[#00B2A9]/70 w-full max-w-md rounded-3xl p-4 shadow-2xl flex flex-col max-h-[82vh]">
            <div className="flex justify-between items-center pb-3 border-b border-white/10">
              <div>
                <span className="text-[10px] font-black tracking-widest text-[#00B2A9] uppercase block">
                  FROST BANK CENTER RADIO &amp; COMMS
                </span>
                <h3 className="text-base font-black text-white uppercase">
                  SHIFT FLOOR FEED ({selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)})
                </h3>
              </div>
              <button onClick={() => setShowCommsDrawer(false)} className="text-[#A1A1AA] hover:text-white">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 py-3 pr-1">
              {floorMessages.map(msg => (
                <div
                  key={msg.id}
                  className={`p-3 rounded-2xl border ${
                    msg.isLead
                      ? 'bg-[#FFCD00]/10 border-[#FFCD00]/40'
                      : 'bg-black/60 border-white/10'
                  }`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className={`text-[10px] font-black uppercase ${
                      msg.isLead ? 'text-[#FFCD00]' : 'text-[#5EEAD4]'
                    }`}>
                      {msg.sender} &middot; {msg.shift} SHIFT
                    </span>
                    <span className="text-[9px] font-mono text-[#71717A]">{msg.timestamp}</span>
                  </div>
                  <p className="text-xs font-bold text-white leading-snug">{msg.text}</p>
                </div>
              ))}
            </div>

            <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-2 border-t border-white/10">
              {['ON MY WAY', 'NEED LEAD KEYS', 'STANCHIONS DONE', 'ADAs LOCKED & CHALKED', 'HEADING TO VOM'].map(chip => (
                <button
                  key={chip}
                  onClick={() => handleSendFloorMessage(chip)}
                  className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-[#00B2A9] hover:text-black text-[10px] font-black uppercase whitespace-nowrap transition"
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="flex gap-2 pt-2">
              <input
                type="text"
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendFloorMessage()}
                placeholder={`Message as ${currentUser.name.split(' ')[0]}...`}
                className="flex-1 bg-black/80 border border-white/20 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-[#00B2A9]"
              />
              <button
                onClick={() => handleSendFloorMessage()}
                className="px-4 py-2.5 bg-[#00B2A9] text-black font-black rounded-xl flex items-center justify-center active:scale-95 transition"
                aria-label="Send message"
              >
                <Send size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: STANDARDIZED TASK PRESET LIBRARY & CUSTOM MGMT BRIEF DISPATCH    */}
      {/* ========================================================================= */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-end sm:items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-[#C4CED4]/60 w-full max-w-md rounded-3xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-3.5">
            <div className="flex justify-between items-center gap-2">
              <div>
                <span className="text-xs font-black tracking-widest uppercase block text-[#C4CED4]">
                  FROST BANK CENTER DISPATCH
                </span>
                <h3 className="text-lg font-black text-white uppercase tracking-wider">
                  PRESET LIBRARY &amp; BRIEF ROUTER
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setShowUploadModal(false);
                    setScheduleSearchFilter('');
                    setShowScheduleEditorModal(true);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-[#FFCD00] text-black text-[10px] font-black uppercase flex items-center gap-1 whitespace-nowrap"
                >
                  <Clock size={12} /> SHIFT SCHEDULE (2-WK)
                </button>
                <button onClick={() => setShowUploadModal(false)} className="text-[#A1A1AA] hover:text-white">
                  <X size={22} />
                </button>
              </div>
            </div>

            {/* MANAGEMENT LIVE FEED / AUDIT LOG BANNER AT TOP OF DISPATCH HUB */}
            <ManagementLiveFeedBanner auditLog={auditLog} compact />

            <div className="bg-black/70 p-3 rounded-2xl border border-white/10">
              <div className="flex justify-between items-center mb-2">
                <label className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">
                  <CalendarCheck size={14} className="text-[#00B2A9]" /> DEPLOY TO DATE:
                </label>
                <span className="text-xs font-mono font-bold text-white bg-white/10 px-2 py-0.5 rounded">
                  {uploadSelectedDay} {MONTH_NAMES[uploadSelectedMonth]}
                </span>
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-1">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => {
                  const isDayActive = uploadSelectedDay === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setUploadSelectedDay(day)}
                      className={`flex-shrink-0 h-10 w-10 rounded-xl flex items-center justify-center border transition-all ${
                        isDayActive
                          ? 'bg-white text-black border-white font-black scale-105'
                          : 'bg-white/5 border-white/15 text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <span className="text-xs font-black">{day}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 bg-black/60 p-1 rounded-xl border border-white/10">
              <button
                onClick={() => setDispatchTab('PRESETS')}
                className={`py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition whitespace-nowrap ${
                  dispatchTab === 'PRESETS' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                PRESET PACKS ({presets.length})
              </button>
              <button
                onClick={() => setDispatchTab('CUSTOM_TEXT')}
                className={`py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition whitespace-nowrap ${
                  dispatchTab === 'CUSTOM_TEXT' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                QUICK REQUEST
              </button>
              <button
                onClick={() => setDispatchTab('NEW_PRESET')}
                className={`py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition whitespace-nowrap ${
                  dispatchTab === 'NEW_PRESET' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                + SAVE PRESET
              </button>
            </div>

            {dispatchTab === 'PRESETS' && (
              <div className="space-y-3">
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {['ALL', 'STAR & LOCKER ROOMS', 'GAMEDAY / BOWL', 'FAN ZONE & BALCONY', 'ADA & CONCERT'].map(cat => (
                    <button
                      key={cat}
                      onClick={() => setPresetCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase whitespace-nowrap border ${
                        presetCategoryFilter === cat
                          ? 'bg-white text-black border-white'
                          : 'bg-white/5 text-[#A1A1AA] border-white/10'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {presets
                    .filter(p => presetCategoryFilter === 'ALL' || p.category === presetCategoryFilter)
                    .map(preset => (
                      <div key={preset.id} className="bg-black/60 border border-white/15 rounded-2xl p-3.5">
                        <div className="flex justify-between items-start gap-2 mb-1.5">
                          <div>
                            <span className="text-[10px] font-black text-[#00B2A9] uppercase block">
                              {preset.level} &middot; {preset.items.length} ITEMS
                            </span>
                            <h4 className="text-sm font-black text-white uppercase">{preset.title}</h4>
                          </div>
                          <button
                            onClick={() => handleDeployPreset(preset)}
                            className="px-3 py-1.5 bg-white text-black font-black text-[11px] uppercase rounded-xl shadow-md active:scale-95 flex-shrink-0 whitespace-nowrap"
                          >
                            DEPLOY
                          </button>
                        </div>
                        <ul className="space-y-1 mt-2 border-t border-white/10 pt-2">
                          {preset.items.slice(0, 3).map((it, idx) => (
                            <li key={idx} className={`text-[11px] font-bold uppercase truncate ${
                              it.cancelled ? 'line-through text-neutral-500' : 'text-[#A1A1AA]'
                            }`}>
                              &bull; {it.text}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {dispatchTab === 'CUSTOM_TEXT' && (
              <div>
                <div className="mb-3">
                  <label className="text-[11px] font-black text-[#A1A1AA] uppercase tracking-wider block mb-1.5">
                    TARGET ARENA LEVEL
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['EVENT LEVEL', 'CHARTER', 'PLAZA', 'TERRACE', 'BALCONY', 'HOT SHEET'] as ArenaLevel[]).map(level => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setTargetUploadLevel(level)}
                        className={`py-2 px-1 text-[10px] font-black uppercase rounded-lg border transition whitespace-nowrap ${
                          targetUploadLevel === level
                            ? 'bg-white text-black border-white'
                            : 'bg-white/5 text-[#71717A] border-white/10'
                        }`}
                      >
                        {level === 'HOT SHEET' ? '🔥 HOT SHEET' : level}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 mb-3">
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">
                      DEPARTMENT OWNER
                    </label>
                    <select
                      value={targetUploadDept}
                      onChange={e => setTargetUploadDept(e.target.value as DeptOwner)}
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                    >
                      <option value="ARENA OPS">ARENA OPS CREW</option>
                      <option value="GREG / FURNITURE">GREG / FURNITURE</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">
                      ROOM / SECTION TAG
                    </label>
                    <input
                      type="text"
                      value={targetRoomTag}
                      onChange={e => setTargetRoomTag(e.target.value)}
                      placeholder="e.g. STAR 3 / B44 / SEC 220"
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase focus:outline-none focus:border-white"
                    />
                  </div>
                </div>

                <label className="text-[11px] font-black text-[#A1A1AA] uppercase tracking-wider block mb-1.5">
                  PASTE TEXT THREAD OR UPPER MGMT OVERRIDE
                </label>
                <textarea
                  rows={5}
                  value={briefTextInput}
                  onChange={e => setBriefTextInput(e.target.value)}
                  placeholder="- SHIFT 20 STANCHIONS TO FAN ZONE RED CIRCLE&#10;- B44 (JANE): ADD LOUNGE CHAIR (GREG'S TEAM)"
                  className="w-full bg-black/70 border border-white/20 rounded-2xl p-3.5 text-sm font-mono font-bold text-white placeholder-[#55555C] focus:outline-none focus:border-white uppercase tracking-wide mb-3.5"
                />

                <button
                  onClick={handleDeployCustomBrief}
                  className="w-full py-4 bg-white text-black font-black text-sm uppercase tracking-wider rounded-xl shadow-lg active:scale-95 transition whitespace-nowrap"
                >
                  DEPLOY TO {uploadSelectedDay} {MONTH_NAMES[uploadSelectedMonth].slice(0, 3)}
                </button>
              </div>
            )}

            {dispatchTab === 'NEW_PRESET' && (
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">PRESET TEMPLATE TITLE</label>
                  <input
                    type="text"
                    value={newPresetTitle}
                    onChange={e => setNewPresetTitle(e.target.value)}
                    placeholder="e.g. STAR 2 HEADLINER ROOM SPEC"
                    className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase focus:outline-none focus:border-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">CATEGORY</label>
                    <select
                      value={newPresetCategory}
                      onChange={e => setNewPresetCategory(e.target.value as PresetTemplate['category'])}
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                    >
                      <option value="STAR & LOCKER ROOMS">STAR &amp; LOCKER ROOMS</option>
                      <option value="GAMEDAY / BOWL">GAMEDAY / BOWL</option>
                      <option value="FAN ZONE & BALCONY">FAN ZONE &amp; BALCONY</option>
                      <option value="ADA & CONCERT">ADA &amp; CONCERT</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">DEFAULT LEVEL</label>
                    <select
                      value={newPresetLevel}
                      onChange={e => setNewPresetLevel(e.target.value as ArenaLevel)}
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                    >
                      {(['EVENT LEVEL', 'CHARTER', 'PLAZA', 'TERRACE', 'BALCONY', 'HOT SHEET'] as ArenaLevel[]).map(lvl => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">DEFAULT DEPT</label>
                    <select
                      value={newPresetDept}
                      onChange={e => setNewPresetDept(e.target.value as DeptOwner)}
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                    >
                      <option value="ARENA OPS">ARENA OPS</option>
                      <option value="GREG / FURNITURE">GREG / FURNITURE</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">ROOM / ZONE TAG</label>
                    <input
                      type="text"
                      value={newPresetRoom}
                      onChange={e => setNewPresetRoom(e.target.value)}
                      placeholder="e.g. STAR 2 / B44"
                      className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">
                    CHECKLIST LINES (ONE PER LINE)
                  </label>
                  <textarea
                    rows={4}
                    value={newPresetLines}
                    onChange={e => setNewPresetLines(e.target.value)}
                    placeholder="- SET (1) 6FT TABLE WITH BLACK LINEN&#10;- SET (2) FOLDING CHAIRS + POWER STRIP"
                    className="w-full bg-black/70 border border-white/20 rounded-xl p-3 text-xs font-mono font-bold text-white uppercase"
                  />
                </div>

                <button
                  onClick={handleSaveNewPreset}
                  className="w-full py-3.5 bg-white text-black font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 shadow-md whitespace-nowrap"
                >
                  <BookmarkPlus size={16} /> SAVE TO PRESET LIBRARY
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: UPPER MANAGEMENT TASK EDIT */}
      {editingTask && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-white/60 w-full max-w-sm rounded-2xl p-5 shadow-2xl">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">
                UPPER MANAGEMENT OVERRIDE
              </h3>
              <button onClick={() => setEditingTask(null)} className="text-[#A1A1AA] hover:text-white">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">TASK INSTRUCTION / QTY</label>
                <textarea
                  rows={3}
                  value={editTaskText}
                  onChange={e => setEditTaskText(e.target.value)}
                  className="w-full bg-black/70 border border-white/20 rounded-xl p-3 text-xs font-black text-white uppercase focus:outline-none focus:border-white"
                />
              </div>

              <div>
                <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">DEPARTMENT ROUTING</label>
                <select
                  value={editTaskDept}
                  onChange={e => setEditTaskDept(e.target.value as DeptOwner)}
                  className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                >
                  <option value="ARENA OPS">ARENA OPS CREW</option>
                  <option value="GREG / FURNITURE">GREG / FURNITURE</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">OVERRIDE NOTE BADGE</label>
                <input
                  type="text"
                  value={editTaskModNote}
                  onChange={e => setEditTaskModNote(e.target.value)}
                  placeholder="e.g. CHANGED PER CONCERT STAFF"
                  className="w-full bg-black/70 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase"
                />
              </div>

              <button
                onClick={saveTaskEdit}
                className="w-full py-3.5 bg-white text-black font-black text-xs uppercase tracking-wider rounded-xl shadow-md whitespace-nowrap"
              >
                SAVE OVERRIDE TO FLOOR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD EVENT */}
      {showAddEventModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-white/50 w-full max-w-sm rounded-2xl p-5 shadow-2xl">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">ADD ARENA EVENT</h3>
              <button onClick={() => setShowAddEventModal(false)} className="text-[#A1A1AA] hover:text-white">
                <X size={20} />
              </button>
            </div>
            <div className="space-y-3.5 mt-3.5">
              <div>
                <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">EVENT NAME</label>
                <input
                  type="text"
                  value={newEventTitle}
                  onChange={e => setNewEventTitle(e.target.value)}
                  placeholder="e.g. CONCERT / SPURS HOME GAME"
                  className="w-full bg-black/60 border border-white/20 rounded-xl p-3 text-sm font-black text-white uppercase focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">CONFIGURATION</label>
                <select
                  value={newEventConfig}
                  onChange={e => setNewEventConfig(e.target.value as 'CONCERT' | 'EXPO' | 'CLASSIC COURT' | 'CUP COURT' | 'RENTAL COURT')}
                  className="w-full bg-black/60 border border-white/20 rounded-xl p-3 text-sm font-black text-white uppercase"
                >
                  <option value="CUP COURT">EMIRATES CUP COURT</option>
                  <option value="CONCERT">CONCERT (END-STAGE)</option>
                  <option value="EXPO">EXPO / PRIVATE FAIR</option>
                  <option value="CLASSIC COURT">CLASSIC BASKETBALL COURT</option>
                  <option value="RENTAL COURT">RENTAL / COLLEGE COURT</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">START TIME</label>
                  <input
                    type="text"
                    value={newEventTime}
                    onChange={e => setNewEventTime(e.target.value)}
                    className="w-full bg-black/60 border border-white/20 rounded-xl p-3 text-sm font-black text-white uppercase"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-1">LEADS</label>
                  <input
                    type="text"
                    value={newEventLeads}
                    onChange={e => setNewEventLeads(e.target.value)}
                    className="w-full bg-black/60 border border-white/20 rounded-xl p-3 text-sm font-black text-white uppercase"
                  />
                </div>
              </div>
              <button
                onClick={handleCreateNewEvent}
                className="w-full py-3.5 mt-2 rounded-xl text-sm font-black uppercase bg-white text-black shadow-md whitespace-nowrap"
              >
                SAVE TO CALENDAR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: ASSIGN TASK */}
      {showAssignModal && activeAssignTask && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-white/50 w-full max-w-sm rounded-2xl p-5 shadow-2xl">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">ASSIGN TASK</h3>
              <button onClick={() => setShowAssignModal(false)} className="text-[#A1A1AA] hover:text-white">
                <X size={20} />
              </button>
            </div>
            <p className="text-xs font-bold text-[#A1A1AA] uppercase mb-3.5 line-clamp-2">{activeAssignTask.text}</p>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {activeRoster.map(member => (
                <button
                  key={member.id}
                  onClick={() => handleAssignTask(activeAssignTask, member, true)}
                  className="w-full p-2.5 bg-white/5 hover:bg-white hover:text-black rounded-lg text-left text-sm font-black uppercase flex justify-between items-center transition"
                >
                  <span>{member.name}</span>
                  <span className="text-[10px] font-bold opacity-80">{member.shift} &middot; {member.role}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: ADD SUB / CALL-IN REPLACEMENT */}
      {isManager && showSubModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-white/50 w-full max-w-xs rounded-2xl p-5 shadow-2xl">
            <h3 className="text-sm font-black text-white uppercase tracking-wider mb-3">
              ADD SUB / FILL CALL-IN
            </h3>
            <input
              type="text"
              value={newSubName}
              onChange={e => setNewSubName(e.target.value)}
              placeholder="STAGEHAND / TEMP NAME"
              className="w-full bg-black/60 border border-white/20 rounded-xl p-3 text-sm font-black text-white mb-2.5 focus:outline-none focus:border-white uppercase"
            />
            <select
              value={newSubShift}
              onChange={e => setNewSubShift(e.target.value as CheckInShift)}
              className="w-full bg-black/60 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase mb-2.5"
            >
              <option value="AM">MORNING SHIFT (3:30A-12P)</option>
              <option value="MID">MID-DAY SHIFT (11A-7P)</option>
              <option value="EVENT">EVENT SHIFT (5P-12:30A)</option>
            </select>
            <select
              value={replacingMemberId}
              onChange={e => setReplacingMemberId(e.target.value)}
              className="w-full bg-black/60 border border-white/20 rounded-xl p-2.5 text-xs font-black text-white uppercase mb-3.5"
            >
              <option value="">-- EXTRA FLOOR CREW (NO CALL-IN) --</option>
              {effectiveRoster.map(m => (
                <option key={m.id} value={m.id}>COVERING CALL-IN: {m.name}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setReplacingMemberId('');
                  setShowSubModal(false);
                }}
                className="flex-1 py-2.5 bg-white/10 text-xs font-black uppercase rounded-lg hover:bg-white/20 whitespace-nowrap"
              >
                CANCEL
              </button>
              <button
                onClick={handleAddSub}
                className="flex-1 py-2.5 bg-white text-black text-xs font-black uppercase rounded-lg shadow-md whitespace-nowrap"
              >
                CHECK IN SUB
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: MANAGER PIN UNLOCK */}
      {showAdminPinModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-[#FFCD00]/70 w-full max-w-xs rounded-2xl p-5 shadow-2xl text-center">
            <ShieldCheck size={28} className="text-[#FFCD00] mx-auto mb-2" />
            <h3 className="text-sm font-black text-white uppercase tracking-wider mb-1">
              MANAGER ACCESS ONLY
            </h3>
            <p className="text-[11px] font-bold text-[#A1A1AA] mb-3">
              Enter Lead PIN (e.g. 210) or check in with a Lead / Management card to unlock Dispatch, 2-Week Shift Schedules &amp; Call-Ins.
            </p>
            <input
              type="password"
              value={adminPinInput}
              onChange={e => setAdminPinInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleUnlockAdminPin()}
              placeholder="ENTER PIN (210)"
              className="w-full bg-black/70 border border-white/20 rounded-xl p-3 text-center text-sm font-mono font-black text-white mb-3 focus:outline-none focus:border-[#FFCD00]"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setPendingManagerModal(null);
                  setShowAdminPinModal(false);
                }}
                className="flex-1 py-2.5 bg-white/10 text-xs font-black uppercase rounded-lg"
              >
                CANCEL
              </button>
              <button
                onClick={handleUnlockAdminPin}
                className="flex-1 py-2.5 bg-[#FFCD00] text-black text-xs font-black uppercase rounded-lg"
              >
                UNLOCK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: 2-WEEK SHIFT SCHEDULE UPLOADER & CALL-IN MANAGER */}
      {isManager && showScheduleEditorModal && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-end sm:items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-[#FFCD00]/70 w-full max-w-md rounded-3xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <span className="text-[10px] font-black tracking-widest uppercase block text-[#FFCD00]">
                  MANAGER 2-WEEK SCHEDULE PORTAL
                </span>
                <h3 className="text-lg font-black text-white uppercase">
                  SHIFT SCHEDULE &middot; {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)}
                </h3>
              </div>
              <button onClick={() => setShowScheduleEditorModal(false)} className="text-[#A1A1AA] hover:text-white">
                <X size={22} />
              </button>
            </div>

            {/* Target Date Selector */}
            <div className="bg-black/60 p-3 rounded-2xl border border-white/10">
              <div className="flex justify-between items-center mb-2">
                <span className="text-[10px] font-black text-[#C4CED4] uppercase">
                  SELECT TARGET DATE ({MONTH_NAMES[selectedMonth]}):
                </span>
                <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                  activeWeekStatus === 'WEEK 2: DRAFT SCHEDULE' ? 'bg-[#FFCD00] text-black' : 'bg-[#00B2A9] text-black'
                }`}>
                  {activeWeekStatus}
                </span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {Array.from({ length: daysInCurrentMonth }, (_, i) => i + 1).map(dayNum => {
                  const dateKey = `${selectedYear}-${selectedMonth}-${dayNum}`;
                  const isActive = selectedDay === dayNum;
                  const isDraft = getWeekStatusForDate(dateKey, dayNum) === 'WEEK 2: DRAFT SCHEDULE';
                  return (
                    <button
                      key={dayNum}
                      type="button"
                      onClick={() => setSelectedDay(dayNum)}
                      className={`flex-shrink-0 w-9 h-9 rounded-xl border flex flex-col items-center justify-center text-xs font-black transition ${
                        isActive
                          ? 'bg-white text-black border-white scale-105'
                          : isDraft
                          ? 'bg-[#FFCD00]/10 border-[#FFCD00]/40 text-[#FFCD00]'
                          : 'bg-white/5 border-white/15 text-[#A1A1AA]'
                      }`}
                    >
                      {dayNum}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Week 1 Final vs Week 2 Draft Status Toggle */}
            <div className="bg-black/60 p-3 rounded-2xl border border-white/10">
              <span className="text-[10px] font-black text-[#A1A1AA] uppercase block mb-2">
                WEEK STATUS BADGE FOR {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)}:
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['WEEK 1: FINAL SCHEDULE', 'WEEK 2: DRAFT SCHEDULE'] as ScheduleWeekStatus[]).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setWeekStatusMap(prev => ({ ...prev, [activeDateKey]: st }));
                      logAudit('SET SCHEDULE STATUS', `${selectedDay} ${MONTH_NAMES[selectedMonth].slice(0, 3)}: ${st}`);
                      playSound('click');
                    }}
                    className={`py-2 px-2 rounded-xl text-[10px] font-black uppercase border transition ${
                      activeWeekStatus === st
                        ? st === 'WEEK 1: FINAL SCHEDULE'
                          ? 'bg-[#00B2A9] text-black border-[#00B2A9]'
                          : 'bg-[#FFCD00] text-black border-[#FFCD00]'
                        : 'bg-white/5 text-[#A1A1AA] border-white/15'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Lead Assignment Quick Edit */}
            <div className="bg-black/60 p-3 rounded-2xl border border-white/10">
              <label className="text-[10px] font-black text-[#C4CED4] uppercase block mb-1.5">
                LEAD ASSIGNMENT FOR {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)}:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={leadsDraftInput}
                  onChange={e => setLeadsDraftInput(e.target.value)}
                  placeholder="CS: 11a-7p | Michael V. 3:30a-12p | Trenton S. 2p-EOC"
                  className="flex-1 bg-black/80 border border-white/20 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FFCD00]"
                />
                <button
                  type="button"
                  onClick={handleUpdateEventLeadsForDate}
                  className="px-3 py-2 rounded-xl bg-white/15 hover:bg-[#00B2A9] hover:text-black text-white text-[10px] font-black uppercase transition whitespace-nowrap"
                >
                  SAVE LEADS
                </button>
              </div>
            </div>

            {/* Bulk 2-Week Paste Box */}
            <div>
              <label className="text-[10px] font-black text-[#C4CED4] uppercase block mb-1">
                PASTE 2-WEEK SCHEDULE TEXT (PIPE | OR NEWLINE SEPARATED)
              </label>
              <textarea
                rows={3}
                value={scheduleBulkPaste}
                onChange={e => setScheduleBulkPaste(e.target.value)}
                placeholder="TRENT WHITE: 3:30 AM - 12:00 PM (AM) | MARIA VARGAS: 11:00 AM - 7:00 PM (MID) | CADEN CARTER: OFF"
                className="w-full bg-black/75 border border-white/20 rounded-xl p-2.5 text-xs font-mono font-bold text-white uppercase mb-2 focus:outline-none focus:border-[#FFCD00]"
              />
              <button
                type="button"
                onClick={handleBulkScheduleImport}
                className="w-full py-2.5 bg-white text-black font-black text-xs uppercase rounded-xl shadow-md"
              >
                APPLY SCHEDULE TO {selectedDay} {MONTH_NAMES[selectedMonth].slice(0, 3)}
              </button>
            </div>

            {/* Individual Crew Inline Call Time & Shift Editor */}
            <div>
              <div className="flex justify-between items-center mb-2 gap-2">
                <span className="text-[10px] font-black text-[#A1A1AA] uppercase">
                  INDIVIDUAL CREW SHIFTS &amp; CALL TIMES
                </span>
                <input
                  type="text"
                  value={scheduleSearchFilter}
                  onChange={e => setScheduleSearchFilter(e.target.value)}
                  placeholder="Filter crew..."
                  className="w-32 bg-black/75 border border-white/20 rounded-lg px-2 py-1 text-[10px] font-bold text-white focus:outline-none focus:border-[#FFCD00]"
                />
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {effectiveRoster
                  .filter(m => !scheduleSearchFilter.trim() || m.name.toLowerCase().includes(scheduleSearchFilter.toLowerCase()))
                  .map(member => (
                    <div key={member.id} className="p-2.5 rounded-xl bg-black/60 border border-white/10 space-y-2">
                      <div className="flex justify-between items-center gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-black text-white uppercase block truncate">{member.name}</span>
                          <span className="text-[9px] font-bold text-[#71717A] uppercase">{member.role}</span>
                        </div>
                        <input
                          type="text"
                          value={member.callTime}
                          onChange={e =>
                            handleUpdateMemberScheduleForDate(
                              member.id,
                              member.shift,
                              e.target.value,
                              member.shift === 'CALL-IN' || member.isCallInOut
                            )
                          }
                          aria-label={`Call time for ${member.name}`}
                          className="w-40 bg-[#090B0E] border border-white/20 rounded-lg px-2 py-1 text-[10px] font-mono font-bold text-white uppercase focus:outline-none focus:border-[#FFCD00]"
                        />
                      </div>

                      <div className="grid grid-cols-5 gap-1">
                        {(['AM', 'MID', 'EVENT', 'OFF', 'CALL-IN'] as ShiftBlock[]).map(sh => {
                          const isCurrent = member.shift === sh;
                          return (
                            <button
                              key={sh}
                              type="button"
                              onClick={() =>
                                handleUpdateMemberScheduleForDate(
                                  member.id,
                                  sh,
                                  DEFAULT_CALL_TIMES[sh],
                                  sh === 'CALL-IN'
                                )
                              }
                              className={`py-1 rounded-lg text-[9px] font-black uppercase border transition ${
                                isCurrent
                                  ? sh === 'AM'
                                    ? 'bg-[#00B2A9] text-black border-[#00B2A9]'
                                    : sh === 'MID'
                                    ? 'bg-[#FFCD00] text-black border-[#FFCD00]'
                                    : sh === 'EVENT'
                                    ? 'bg-[#EF426F] text-white border-[#EF426F]'
                                    : sh === 'CALL-IN'
                                    ? 'bg-[#991B1B] text-white border-[#EF426F]'
                                    : 'bg-white text-black border-white'
                                  : 'bg-white/5 text-[#A1A1AA] border-white/10 hover:text-white'
                              }`}
                            >
                              {sh === 'CALL-IN' ? 'CALL-IN' : sh}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 8: PERSONAL ASSIGNMENT NOTIFICATIONS DRAWER */}
      {showNotifDrawer && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-4">
          <div className="bg-[#0D1016] border-2 border-[#FFCD00]/70 w-full max-w-md rounded-3xl p-4 shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center pb-3 border-b border-white/10">
              <div>
                <span className="text-[10px] font-black tracking-widest text-[#FFCD00] uppercase block">
                  DIRECT TASK DISPATCH ALERTS
                </span>
                <h3 className="text-base font-black text-white uppercase">
                  ASSIGNED TO {currentUser.name} ({myNotifications.length})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {myNotifications.length > 0 && (
                  <button
                    onClick={() =>
                      setUserNotifications(prev =>
                        prev.map(n =>
                          n.targetUserId === currentUserId || (n.targetShift && n.targetShift === currentUser.shift)
                            ? {
                                ...n,
                                readByUserIds: n.readByUserIds.includes(currentUserId)
                                  ? n.readByUserIds
                                  : [...n.readByUserIds, currentUserId]
                              }
                            : n
                        )
                      )
                    }
                    className="text-[10px] font-black uppercase text-[#5EEAD4] underline"
                  >
                    MARK READ
                  </button>
                )}
                <button onClick={() => setShowNotifDrawer(false)} className="text-[#A1A1AA] hover:text-white">
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 py-3 pr-1">
              {myNotifications.length === 0 ? (
                <div className="text-center py-8">
                  <Bell size={24} className="text-[#52525B] mx-auto mb-2" />
                  <span className="text-xs font-black text-[#71717A] uppercase block">
                    NO MANUAL ASSIGNMENTS FOR {currentUser.name} YET
                  </span>
                </div>
              ) : (
                myNotifications.map(notif => (
                  <div
                    key={notif.id}
                    onClick={() => {
                      setSelectedLevel(notif.level);
                      setActiveHub('TASKS');
                      setUserNotifications(prev =>
                        prev.map(n =>
                          n.id === notif.id
                            ? {
                                ...n,
                                readByUserIds: n.readByUserIds.includes(currentUserId)
                                  ? n.readByUserIds
                                  : [...n.readByUserIds, currentUserId]
                              }
                            : n
                        )
                      );
                      setShowNotifDrawer(false);
                    }}
                    className={`p-3 rounded-2xl border cursor-pointer transition ${
                      notif.readByUserIds.includes(currentUserId)
                        ? 'bg-black/50 border-white/10 opacity-75'
                        : 'bg-[#FFCD00]/15 border-[#FFCD00]/70'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-black uppercase text-[#FFCD00]">
                        {notif.level} {notif.roomTag ? `• ${notif.roomTag}` : ''}
                      </span>
                      <span className="text-[9px] font-mono text-[#A1A1AA]">{notif.timestamp}</span>
                    </div>
                    <p className="text-xs font-black text-white uppercase leading-snug">
                      {notif.taskText}
                    </p>
                    <span className="text-[9px] font-bold text-[#5EEAD4] uppercase block mt-1">
                      FROM {notif.assignedBy} &bull; TAP TO VIEW TASK
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
