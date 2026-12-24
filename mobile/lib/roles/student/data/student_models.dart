import 'package:flutter/foundation.dart';

/// Timeframe windows inspired by Harvee (1410946995) & Family (1940261900).
enum AnalyticsWindow {
  sevenDays('7 Days'),
  fourWeeks('4 Weeks'),
  term('Term');

  const AnalyticsWindow(this.label);
  final String label;
}

/// Attendance status cells for the Harvee-inspired dot-matrix activity grid.
enum MatrixCellStatus { none, present, late, absent, upcoming }

@immutable
class StudentSubjectStat {
  const StudentSubjectStat({
    required this.id,
    required this.name,
    required this.code,
    required this.faculty,
    required this.attended,
    required this.conducted,
    required this.late,
    required this.missed,
    required this.threshold,
    required this.allowableAbsences,
    required this.classesNeeded,
    this.nextSlot,
  });

  final String id;
  final String name;
  final String code;
  final String faculty;
  final int attended;
  final int conducted;
  final int late;
  final int missed;
  final double threshold;
  final int allowableAbsences;
  final int classesNeeded;
  final String? nextSlot;

  double get percentage =>
      conducted == 0 ? 100.0 : ((attended / conducted) * 100).clamp(0.0, 100.0);

  bool get isEligible => percentage >= threshold;

  factory StudentSubjectStat.fromJson(Map<String, dynamic> j) {
    final att = (j['attended'] ?? j['present'] ?? 0) as num;
    final cond = (j['conducted'] ?? j['total'] ?? 0) as num;
    final th = (j['threshold'] ?? 75) as num;
    final pct = cond > 0 ? (att / cond) * 100 : 100.0;
    final allow = (j['allowable_absences'] as num?)?.toInt() ??
        _calcSafeBunks(att.toInt(), cond.toInt(), th.toDouble());
    final need = (j['classes_needed'] as num?)?.toInt() ??
        _calcClassesNeeded(att.toInt(), cond.toInt(), th.toDouble());
    final slots = (j['scheduled_slots'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    String? slotStr;
    if (slots.isNotEmpty) {
      final s = slots.first;
      slotStr = '${s['day'] ?? ''} ${s['time'] ?? ''} · ${s['room'] ?? ''}'.trim();
    }
    return StudentSubjectStat(
      id: (j['id'] ?? j['subject_code'] ?? j['subject_name'] ?? '').toString(),
      name: (j['subject_name'] ?? j['subject'] ?? 'Subject').toString(),
      code: (j['subject_code'] ?? '').toString(),
      faculty: (j['faculty_name'] ?? 'Assigned Faculty').toString(),
      attended: att.toInt(),
      conducted: cond.toInt(),
      late: (j['late'] as num?)?.toInt() ?? 0,
      missed: (j['missed'] as num?)?.toInt() ??
          (pct < 100 ? (cond - att).toInt().clamp(0, cond.toInt()) : 0),
      threshold: th.toDouble(),
      allowableAbsences: allow,
      classesNeeded: need,
      nextSlot: slotStr,
    );
  }
}

@immutable
class StudentHistoryLog {
  const StudentHistoryLog({
    required this.id,
    required this.sessionId,
    required this.subject,
    required this.code,
    required this.dateLabel,
    required this.status,
    required this.method,
    required this.room,
    this.receiptId,
    this.disputeStatus,
    this.timestamp,
  });

  final String id;
  final String sessionId;
  final String subject;
  final String code;
  final String dateLabel;
  final String status; // Present, Late, Absent, Excused
  final String method; // FACE, QR, ROSTER
  final String room;
  final String? receiptId;
  final String? disputeStatus;
  final DateTime? timestamp;

  bool get isPresent => status.toLowerCase() == 'present';
  bool get isLate => status.toLowerCase() == 'late';
  bool get isAbsent => status.toLowerCase() == 'absent';

  factory StudentHistoryLog.fromJson(Map<String, dynamic> j) {
    final date = (j['date'] ?? '').toString();
    final time = (j['time'] ?? '').toString();
    final rawTs = (j['registration_time'] ?? j['updated_at'] ?? '').toString();
    final parsedTs =
        DateTime.tryParse(rawTs) ??
        (date.isNotEmpty
            ? DateTime.tryParse(time.isNotEmpty ? '${date}T$time:00' : date)
            : null);
    return StudentHistoryLog(
      id: (j['id'] ?? j['_id'] ?? j['receipt_id'] ?? '').toString(),
      sessionId: (j['session_id'] ?? j['id'] ?? '').toString(),
      subject: (j['subject'] ?? 'Class Session').toString(),
      code: (j['subject_code'] ?? '').toString(),
      dateLabel: [date, time].where((s) => s.isNotEmpty).join(' · '),
      status: (j['status'] ?? 'Present').toString(),
      method: (j['verified_by'] ?? j['method'] ?? 'QR').toString().toUpperCase(),
      room: (j['room'] ?? 'Classroom').toString(),
      receiptId: j['receipt_id']?.toString(),
      disputeStatus: j['correction_status']?.toString(),
      timestamp: parsedTs,
    );
  }
}

@immutable
class StudentWindowSnapshot {
  const StudentWindowSnapshot({
    required this.window,
    required this.rangeLabel,
    required this.percentage,
    required this.delta,
    required this.presentCount,
    required this.lateCount,
    required this.absentCount,
    required this.rowLabels,
    required this.colLabels,
    required this.matrix,
    required this.trendPoints,
    required this.trendLabels,
  });

  final AnalyticsWindow window;
  final String rangeLabel;
  final double percentage;
  final double delta; // percentage points vs previous equivalent window
  final int presentCount;
  final int lateCount;
  final int absentCount;
  final List<String> rowLabels;
  final List<String> colLabels;
  final List<List<MatrixCellStatus>> matrix;
  final List<double> trendPoints; // 0.0..1.0
  final List<String> trendLabels;

  int get totalCount => presentCount + lateCount + absentCount;

  /// Aggregates real backend attendance history into the chosen timeframe
  /// (`7 Days`, `4 Weeks`, or `Term`) with exact counts, delta, dot-matrix,
  /// and spline trend coordinates.
  static StudentWindowSnapshot fromHistory(
    AnalyticsWindow window,
    List<StudentHistoryLog> logs, {
    DateTime? now,
    double? fallbackOverallPct,
  }) {
    final ref = (now ?? DateTime.now()).toLocal();
    final today = DateTime(ref.year, ref.month, ref.day);
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    MatrixCellStatus toCell(StudentHistoryLog l) => l.isAbsent
        ? MatrixCellStatus.absent
        : (l.isLate ? MatrixCellStatus.late : MatrixCellStatus.present);

    MatrixCellStatus worse(MatrixCellStatus a, MatrixCellStatus b) {
      int rank(MatrixCellStatus s) => switch (s) {
        MatrixCellStatus.absent => 4,
        MatrixCellStatus.late => 3,
        MatrixCellStatus.present => 2,
        MatrixCellStatus.upcoming => 1,
        MatrixCellStatus.none => 0,
      };
      return rank(b) > rank(a) ? b : a;
    }

    (int p, int l, int a) tally(Iterable<StudentHistoryLog> items) {
      var p = 0, l = 0, a = 0;
      for (final item in items) {
        if (item.isAbsent) {
          a++;
        } else if (item.isLate) {
          l++;
        } else {
          p++;
        }
      }
      return (p, l, a);
    }

    double pctOf(int p, int l, int a) {
      final tot = p + l + a;
      if (tot == 0) return (fallbackOverallPct ?? 100.0).clamp(0.0, 100.0);
      return (((p + l) / tot) * 100.0).clamp(0.0, 100.0);
    }

    final dated = logs
        .where((e) => e.timestamp != null)
        .map((e) => (log: e, dt: e.timestamp!.toLocal()))
        .toList(growable: false);

    if (window == AnalyticsWindow.sevenDays) {
      final start = today.subtract(const Duration(days: 6));
      final prevStart = start.subtract(const Duration(days: 7));
      final inWin = dated.where((e) => !e.dt.isBefore(start)).toList();
      final inPrev = dated
          .where((e) => !e.dt.isBefore(prevStart) && e.dt.isBefore(start))
          .toList();
      final (p, l, a) = tally(inWin.map((e) => e.log));
      final (pp, pl, pa) = tally(inPrev.map((e) => e.log));
      final pct = pctOf(p, l, a);
      final prevPct = (pp + pl + pa) == 0 ? pct : pctOf(pp, pl, pa);

      const cols = [9, 10, 11, 13, 14, 15];
      final matrix = List.generate(
        6,
        (_) => List.filled(cols.length, MatrixCellStatus.none),
      );
      for (final entry in inWin) {
        final r = (entry.dt.weekday - 1).clamp(0, 5);
        var bestCol = 0;
        var bestDiff = 999;
        for (var i = 0; i < cols.length; i++) {
          final diff = (entry.dt.hour - cols[i]).abs();
          if (diff < bestDiff) {
            bestDiff = diff;
            bestCol = i;
          }
        }
        matrix[r][bestCol] = worse(matrix[r][bestCol], toCell(entry.log));
      }

      final trendPts = <double>[];
      final trendLbls = <String>[];
      for (var d = 5; d >= 0; d--) {
        final day = today.subtract(Duration(days: d));
        final dayItems = dated.where(
          (e) =>
              e.dt.year == day.year &&
              e.dt.month == day.month &&
              e.dt.day == day.day,
        );
        final (dp, dl, da) = tally(dayItems.map((e) => e.log));
        trendPts.add(
          (dp + dl + da) == 0 ? (pct / 100.0) : ((dp + dl) / (dp + dl + da)),
        );
        trendLbls.add(d == 0 ? 'Today' : weekdays[day.weekday - 1]);
      }

      return StudentWindowSnapshot(
        window: window,
        rangeLabel:
            '${months[start.month - 1]} ${start.day} – ${months[today.month - 1]} ${today.day}',
        percentage: pct,
        delta: double.parse((pct - prevPct).toStringAsFixed(1)),
        presentCount: p,
        lateCount: l,
        absentCount: a,
        rowLabels: const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        colLabels: const ['09', '10', '11', '13', '14', '15'],
        matrix: matrix,
        trendPoints: trendPts,
        trendLabels: trendLbls,
      );
    }

    if (window == AnalyticsWindow.fourWeeks) {
      final start = today.subtract(const Duration(days: 27));
      final prevStart = start.subtract(const Duration(days: 28));
      final inWin = dated.where((e) => !e.dt.isBefore(start)).toList();
      final inPrev = dated
          .where((e) => !e.dt.isBefore(prevStart) && e.dt.isBefore(start))
          .toList();
      final (p, l, a) = tally(inWin.map((e) => e.log));
      final (pp, pl, pa) = tally(inPrev.map((e) => e.log));
      final pct = pctOf(p, l, a);
      final prevPct = (pp + pl + pa) == 0 ? pct : pctOf(pp, pl, pa);

      final matrix = List.generate(
        4,
        (_) => List.filled(6, MatrixCellStatus.none),
      );
      final trendPts = <double>[];
      for (var w = 0; w < 4; w++) {
        final wStart = start.add(Duration(days: w * 7));
        final wEnd = wStart.add(const Duration(days: 7));
        final wItems = inWin
            .where((e) => !e.dt.isBefore(wStart) && e.dt.isBefore(wEnd))
            .toList();
        for (final entry in wItems) {
          final col = (entry.dt.weekday - 1).clamp(0, 5);
          matrix[w][col] = worse(matrix[w][col], toCell(entry.log));
        }
        final (wp, wl, wa) = tally(wItems.map((e) => e.log));
        trendPts.add(
          (wp + wl + wa) == 0 ? (pct / 100.0) : ((wp + wl) / (wp + wl + wa)),
        );
      }

      return StudentWindowSnapshot(
        window: window,
        rangeLabel:
            '${months[start.month - 1]} ${start.day} – ${months[today.month - 1]} ${today.day}',
        percentage: pct,
        delta: double.parse((pct - prevPct).toStringAsFixed(1)),
        presentCount: p,
        lateCount: l,
        absentCount: a,
        rowLabels: const ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'],
        colLabels: const ['M', 'T', 'W', 'T', 'F', 'S'],
        matrix: matrix,
        trendPoints: trendPts,
        trendLabels: const ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'],
      );
    }

    // Term: last 6 calendar months ending in current month
    final monthStarts = List.generate(6, (i) {
      final offset = 5 - i;
      return DateTime(today.year, today.month - offset, 1);
    });
    final matrix = List.generate(
      6,
      (_) => List.filled(6, MatrixCellStatus.none),
    );
    final rowLabels = <String>[];
    final trendPts = <double>[];
    final inTerm = <StudentHistoryLog>[];

    for (var m = 0; m < 6; m++) {
      final ms = monthStarts[m];
      final me = DateTime(ms.year, ms.month + 1, 1);
      rowLabels.add(months[ms.month - 1]);
      final mItems = dated
          .where((e) => !e.dt.isBefore(ms) && e.dt.isBefore(me))
          .toList();
      inTerm.addAll(mItems.map((e) => e.log));
      for (final entry in mItems) {
        final col = ((entry.dt.day - 1) ~/ 5).clamp(0, 5);
        matrix[m][col] = worse(matrix[m][col], toCell(entry.log));
      }
      final (mp, ml, ma) = tally(mItems.map((e) => e.log));
      trendPts.add(
        (mp + ml + ma) == 0 ? 0.0 : ((mp + ml) / (mp + ml + ma)),
      );
    }

    final (p, l, a) = tally(inTerm);
    final pct = pctOf(p, l, a);
    final filledPts = [
      for (final pt in trendPts) pt == 0.0 ? (pct / 100.0) : pt,
    ];
    final firstAvg = (filledPts[0] + filledPts[1] + filledPts[2]) / 3.0;
    final lastAvg = (filledPts[3] + filledPts[4] + filledPts[5]) / 3.0;

    return StudentWindowSnapshot(
      window: window,
      rangeLabel:
          '${rowLabels.first} – ${rowLabels.last} ${today.year}',
      percentage: pct,
      delta: double.parse(((lastAvg - firstAvg) * 100.0).toStringAsFixed(1)),
      presentCount: p,
      lateCount: l,
      absentCount: a,
      rowLabels: rowLabels,
      colLabels: const ['1–5', '6–10', '11–15', '16–20', '21–25', '26+'],
      matrix: matrix,
      trendPoints: filledPts,
      trendLabels: rowLabels,
    );
  }
}

@immutable
class StudentMilestone {
  const StudentMilestone({
    required this.id,
    required this.days,
    required this.title,
    required this.description,
    required this.unlocked,
    required this.progress,
  });

  final String id;
  final int days;
  final String title;
  final String description;
  final bool unlocked;
  final double progress; // 0..1

  factory StudentMilestone.fromJson(Map<String, dynamic> j) {
    final raw = (j['progress'] as num?)?.toDouble() ?? 0.0;
    return StudentMilestone(
      id: (j['id'] ?? '').toString(),
      days: (j['days'] as num?)?.toInt() ?? 0,
      title: (j['title'] ?? 'Milestone').toString(),
      description: (j['description'] ?? '').toString(),
      unlocked: j['unlocked'] == true,
      progress: (raw > 1 ? raw / 100.0 : raw).clamp(0.0, 1.0),
    );
  }
}

@immutable
class StudentAnnouncement {
  const StudentAnnouncement({
    required this.id,
    required this.title,
    required this.message,
    required this.category,
    required this.priority,
    required this.sender,
    required this.pinned,
    required this.dateLabel,
  });

  final String id;
  final String title;
  final String message;
  final String category;
  final String priority;
  final String sender;
  final bool pinned;
  final String dateLabel;

  factory StudentAnnouncement.fromJson(Map<String, dynamic> j) {
    final rawDate = (j['created_at'] ?? j['date_label'] ?? '').toString();
    final date = rawDate.length >= 10 ? rawDate.substring(0, 10) : rawDate;
    return StudentAnnouncement(
      id: (j['id'] ?? '').toString(),
      title: (j['title'] ?? 'Announcement').toString(),
      message: (j['message'] ?? '').toString(),
      category: (j['category'] ?? 'general').toString(),
      priority: (j['priority'] ?? 'Normal').toString(),
      sender: (j['sender'] ?? 'Administration').toString(),
      pinned: j['pinned'] == true,
      dateLabel: date,
    );
  }
}

@immutable
class StudentGuardianLink {
  const StudentGuardianLink({
    required this.id,
    required this.name,
    required this.email,
    required this.relationship,
    required this.status,
    required this.permissions,
  });

  final String id;
  final String name;
  final String email;
  final String relationship;
  final String status;
  final Map<String, bool> permissions;

  factory StudentGuardianLink.fromJson(Map<String, dynamic> j) {
    final rawPerms = j['permissions'] is Map<String, dynamic>
        ? j['permissions'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return StudentGuardianLink(
      id: (j['id'] ?? j['_id'] ?? '').toString(),
      name: (j['parent_name'] ?? j['name'] ?? 'Guardian').toString(),
      email: (j['parent_email'] ?? j['email'] ?? '').toString(),
      relationship: (j['relationship_type'] ?? j['relationship'] ?? 'guardian')
          .toString()
          .replaceAll('_', ' '),
      status: (j['status'] ?? 'pending').toString(),
      permissions: {
        for (final e in rawPerms.entries) e.key: e.value == true,
      },
    );
  }
}

int _calcSafeBunks(int attended, int conducted, double targetPct) {
  if (conducted <= 0 || targetPct <= 0) return 0;
  final maxTotal = (attended / (targetPct / 100.0)).floor();
  final diff = maxTotal - conducted;
  return diff > 0 ? diff : 0;
}

int _calcClassesNeeded(int attended, int conducted, double targetPct) {
  if (conducted <= 0 || targetPct >= 100) return 0;
  final p = targetPct / 100.0;
  if (attended / conducted >= p) return 0;
  final needed = ((p * conducted - attended) / (1 - p)).ceil();
  return needed > 0 ? needed : 0;
}

/// Deterministic attendance forecast helper matching backend safe-bunk policy.
abstract final class StudentForecastMath {
  static double project({
    required int attended,
    required int conducted,
    required int attendUpcoming,
    required int missUpcoming,
  }) {
    final newAttended = attended + attendUpcoming;
    final newTotal = conducted + attendUpcoming + missUpcoming;
    if (newTotal <= 0) return 100.0;
    return ((newAttended / newTotal) * 100.0).clamp(0.0, 100.0);
  }

  static int safeBunks(int attended, int conducted, {double targetPct = 75.0}) =>
      _calcSafeBunks(attended, conducted, targetPct);

  static int classesNeeded(
    int attended,
    int conducted, {
    double targetPct = 75.0,
  }) => _calcClassesNeeded(attended, conducted, targetPct);
}

/// Built-in preview snapshots used in Demo Mode and as graceful fallback when
/// optional analytics endpoints are unavailable offline.
abstract final class StudentPreviewData {
  static const List<StudentSubjectStat> subjects = [
    StudentSubjectStat(
      id: 'cs301',
      name: 'Operating Systems',
      code: 'CS301',
      faculty: 'Dr. Meera Nair',
      attended: 18,
      conducted: 19,
      late: 1,
      missed: 1,
      threshold: 75,
      allowableAbsences: 5,
      classesNeeded: 0,
      nextSlot: 'Today · 09:00 · Block A 204',
    ),
    StudentSubjectStat(
      id: 'cs304',
      name: 'Computer Networks',
      code: 'CS304',
      faculty: 'Prof. Arun Rao',
      attended: 15,
      conducted: 16,
      late: 0,
      missed: 1,
      threshold: 75,
      allowableAbsences: 4,
      classesNeeded: 0,
      nextSlot: 'Today · 10:15 · Lab 3',
    ),
    StudentSubjectStat(
      id: 'cs302',
      name: 'Database Systems',
      code: 'CS302',
      faculty: 'Dr. Kavita Iyer',
      attended: 11,
      conducted: 15,
      late: 2,
      missed: 4,
      threshold: 75,
      allowableAbsences: 0,
      classesNeeded: 1,
      nextSlot: 'Tomorrow · 09:30 · Block B 102',
    ),
    StudentSubjectStat(
      id: 'cs305',
      name: 'Software Engineering',
      code: 'CS305',
      faculty: 'Prof. Rohan Verma',
      attended: 16,
      conducted: 16,
      late: 0,
      missed: 0,
      threshold: 75,
      allowableAbsences: 5,
      classesNeeded: 0,
      nextSlot: 'Wed · 11:30 · Block A 108',
    ),
  ];

  static List<StudentSubjectStat> get normalizedSubjects => subjects;

  static const List<StudentHistoryLog> history = [
    StudentHistoryLog(
      id: 'h1',
      sessionId: 'sess-cs301-1224',
      subject: 'Operating Systems',
      code: 'CS301',
      dateLabel: 'Today · 09:02 AM',
      status: 'Present',
      method: 'FACE',
      room: 'Block A · 204',
      receiptId: 'SF-FA-9021',
    ),
    StudentHistoryLog(
      id: 'h2',
      sessionId: 'sess-cs304-1223',
      subject: 'Computer Networks',
      code: 'CS304',
      dateLabel: 'Yesterday · 10:18 AM',
      status: 'Present',
      method: 'QR',
      room: 'Lab 3',
      receiptId: 'SF-QR-8840',
    ),
    StudentHistoryLog(
      id: 'h3',
      sessionId: 'sess-cs302-1222',
      subject: 'Database Systems',
      code: 'CS302',
      dateLabel: 'Mon · 09:34 AM',
      status: 'Absent',
      method: 'ROSTER',
      room: 'Block B · 102',
      receiptId: 'SF-AB-8712',
    ),
    StudentHistoryLog(
      id: 'h4',
      sessionId: 'sess-cs305-1220',
      subject: 'Software Engineering',
      code: 'CS305',
      dateLabel: 'Fri · 11:35 AM',
      status: 'Late',
      method: 'QR',
      room: 'Block A · 108',
      receiptId: 'SF-QR-8620',
    ),
  ];

  static const List<StudentMilestone> milestones = [
    StudentMilestone(
      id: 'm3',
      days: 3,
      title: '3-Day Momentum',
      description: 'Attended 3 consecutive active class days',
      unlocked: true,
      progress: 1.0,
    ),
    StudentMilestone(
      id: 'm7',
      days: 7,
      title: 'Weekly Consistency',
      description: 'Maintained a full 7-day class streak',
      unlocked: true,
      progress: 1.0,
    ),
    StudentMilestone(
      id: 'm14',
      days: 14,
      title: 'Fortnight Focus',
      description: 'Two consecutive weeks of verified check-ins',
      unlocked: true,
      progress: 1.0,
    ),
    StudentMilestone(
      id: 'm30',
      days: 30,
      title: 'Monthly Scholar',
      description: '30 days of unbroken academic presence',
      unlocked: false,
      progress: 14 / 30,
    ),
  ];

  static const List<StudentAnnouncement> announcements = [
    StudentAnnouncement(
      id: 'a1',
      title: 'End-Semester Eligibility Cutoff Reminder',
      message:
          'Minimum 75% attendance is required across registered courses before final exam hall-ticket generation.',
      category: 'policy',
      priority: 'High',
      sender: 'Academic Office',
      pinned: true,
      dateLabel: 'Dec 24 · 08:30 AM',
    ),
    StudentAnnouncement(
      id: 'a2',
      title: 'CS304 Lab Rescheduled to Lab 3',
      message:
          'Computer Networks practical batch B meets in Lab 3 at 10:15 AM with dynamic QR check-in enabled.',
      category: 'timetable',
      priority: 'Normal',
      sender: 'Prof. Arun Rao',
      pinned: false,
      dateLabel: 'Dec 23 · 04:10 PM',
    ),
    StudentAnnouncement(
      id: 'a3',
      title: 'Campus Hackathon Duty Leave',
      message:
          'Participants attending the Winter AI Sprint may submit academic leave with event pass proof.',
      category: 'exam',
      priority: 'Info',
      sender: 'Student Affairs',
      pinned: false,
      dateLabel: 'Dec 21 · 11:00 AM',
    ),
  ];

  static const List<StudentGuardianLink> guardians = [
    StudentGuardianLink(
      id: 'g1',
      name: 'Rajesh Sharma',
      email: 'rajesh.sharma@example.com',
      relationship: 'Father',
      status: 'active',
      permissions: {
        'view_attendance': true,
        'view_timetable': true,
        'view_leaves': true,
        'download_reports': false,
      },
    ),
  ];

  static StudentWindowSnapshot snapshotFor(
    AnalyticsWindow window, {
    double? liveOverallPct,
    int? liveAttended,
    int? liveTotal,
  }) {
    final pct = (liveOverallPct ?? 92.4).clamp(0.0, 100.0);
    final present = liveAttended ?? 61;
    final total = liveTotal ?? 66;
    final absent = (total - present).clamp(0, total);
    return switch (window) {
      AnalyticsWindow.sevenDays => StudentWindowSnapshot(
        window: window,
        rangeLabel: 'Dec 18 – Dec 24',
        percentage: pct,
        delta: 2.4,
        presentCount: 11,
        lateCount: 2,
        absentCount: 1,
        rowLabels: const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        colLabels: const ['09', '10', '11', '13', '14', '15'],
        matrix: const [
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.late,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.absent,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.upcoming,
          ],
          [
            MatrixCellStatus.late,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
            MatrixCellStatus.upcoming,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
            MatrixCellStatus.none,
          ],
        ],
        trendPoints: const [0.85, 0.90, 0.86, 0.94, 0.92, 0.95],
        trendLabels: const ['Thu', 'Fri', 'Mon', 'Tue', 'Wed', 'Today'],
      ),
      AnalyticsWindow.fourWeeks => StudentWindowSnapshot(
        window: window,
        rangeLabel: 'Nov 26 – Dec 24',
        percentage: (pct - 1.2).clamp(0.0, 100.0),
        delta: 1.8,
        presentCount: 38,
        lateCount: 4,
        absentCount: 3,
        rowLabels: const ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'],
        colLabels: const ['M', 'T', 'W', 'T', 'F', 'S'],
        matrix: const [
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.late,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.absent,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.late,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.absent,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
          ],
          [
            MatrixCellStatus.late,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.upcoming,
            MatrixCellStatus.none,
          ],
        ],
        trendPoints: const [0.82, 0.87, 0.89, 0.91],
        trendLabels: const ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'],
      ),
      AnalyticsWindow.term => StudentWindowSnapshot(
        window: window,
        rangeLabel: 'Jul – Dec 2026',
        percentage: pct,
        delta: 4.1,
        presentCount: present,
        lateCount: 3,
        absentCount: absent,
        rowLabels: const ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        colLabels: const ['W1', 'W2', 'W3', 'W4', 'W5', 'L'],
        matrix: const [
          [
            MatrixCellStatus.present,
            MatrixCellStatus.late,
            MatrixCellStatus.present,
            MatrixCellStatus.absent,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.late,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.absent,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
          ],
          [
            MatrixCellStatus.late,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.late,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.none,
            MatrixCellStatus.present,
          ],
          [
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.present,
            MatrixCellStatus.upcoming,
            MatrixCellStatus.none,
            MatrixCellStatus.upcoming,
          ],
        ],
        trendPoints: const [0.84, 0.88, 0.91, 0.86, 0.93, 0.92],
        trendLabels: const ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      ),
    };
  }
}
