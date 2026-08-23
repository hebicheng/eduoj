package com.eduoj.common.security;

/**
 * 能力码常量(与前端 web/src/shared/types/domain.ts 的 Capability 一一对应)。
 * 权威分配关系见各模块需求文档权限矩阵;裁决规则见 05 §2.3。
 */
public final class Capability {

    private Capability() {}

    // auth / profile / 通用
    public static final String AUTH_LOGIN = "auth.login";
    public static final String AUTH_LOGOUT = "auth.logout";
    public static final String PROFILE_READ_OWN = "profile.read.own";
    public static final String PROFILE_UPDATE_OWN = "profile.update.own";
    public static final String NOTIFICATION_READ = "notification.read";
    public static final String SEARCH_GLOBAL = "search.global";

    // problem(01)
    public static final String PROBLEM_LIST_PUBLIC = "problem.list.public";
    public static final String PROBLEM_READ_PUBLIC = "problem.read.public";
    public static final String PROBLEM_SUBMIT = "problem.submit";
    public static final String PROBLEM_RUN = "problem.run";
    public static final String PROBLEM_CREATE_OWN = "problem.create.own";
    public static final String PROBLEM_UPDATE_OWN = "problem.update.own";
    public static final String PROBLEM_DELETE_OWN = "problem.delete.own";
    public static final String PROBLEM_PUBLISH_OWN = "problem.publish.own";
    public static final String PROBLEM_TESTCASE_MANAGE_OWN = "problem.testcase.manage.own";
    public static final String PROBLEM_COURSE_CREATE = "problem.course.create";
    public static final String PROBLEM_COURSE_UPDATE = "problem.course.update";
    public static final String PROBLEM_REVIEW_PUBLIC = "problem.review.public";
    public static final String PROBLEM_MANAGE_ALL = "problem.manage.all";

    // contest(03)
    public static final String CONTEST_LIST_PUBLIC = "contest.list.public";
    public static final String CONTEST_REGISTER = "contest.register";
    public static final String CONTEST_ENTER = "contest.enter";
    public static final String CONTEST_SUBMIT = "contest.submit";
    public static final String CONTEST_STANDING_READ = "contest.standing.read";
    public static final String CONTEST_VIRTUAL_JOIN = "contest.virtual.join";
    public static final String CONTEST_CREATE_OWN = "contest.create.own";
    public static final String CONTEST_UPDATE_OWN = "contest.update.own";
    public static final String CONTEST_DELETE_OWN = "contest.delete.own";
    public static final String CONTEST_FREEZE_OWN = "contest.freeze.own";
    public static final String CONTEST_EXPORT_OWN = "contest.export.own";
    public static final String CONTEST_MANAGE_ALL = "contest.manage.all";

    // course / homework(04)
    public static final String COURSE_READ_JOINED = "course.read.joined";
    public static final String COURSE_CREATE_OWN = "course.create.own";
    public static final String COURSE_UPDATE_OWN = "course.update.own";
    public static final String COURSE_STUDENT_LIST_OWN = "course.student.list.own";
    public static final String COURSE_STUDENT_IMPORT_OWN = "course.student.import.own";
    public static final String COURSE_STUDENT_REMOVE_OWN = "course.student.remove.own";
    public static final String COURSE_ANALYTICS_READ_OWN = "course.analytics.read.own";
    public static final String COURSE_MANAGE_ALL = "course.manage.all";
    public static final String HOMEWORK_READ_JOINED = "homework.read.joined";
    public static final String HOMEWORK_SUBMIT = "homework.submit";
    public static final String HOMEWORK_CREATE_OWN = "homework.create.own";
    public static final String HOMEWORK_UPDATE_OWN = "homework.update.own";
    public static final String HOMEWORK_PUBLISH_OWN = "homework.publish.own";
    public static final String HOMEWORK_GRADE_OWN = "homework.grade.own";
    public static final String HOMEWORK_EXPORT_OWN = "homework.export.own";
    public static final String PLAGIARISM_RUN_OWN = "plagiarism.run.own";
    public static final String PLAGIARISM_RESOLVE_OWN = "plagiarism.resolve.own";
    public static final String EXAM_MANAGE_OWN = "exam.manage.own";
    public static final String EXAM_TAKE_JOINED = "exam.take.joined";
    public static final String EXAM_MANAGE_ALL = "exam.manage.all";

    // user / role(05)
    public static final String USER_LIST_COURSE = "user.list.course";
    public static final String USER_CREATE_COURSE = "user.create.course";
    public static final String USER_RESET_COURSE = "user.reset.course";
    public static final String USER_LIST_ALL = "user.list.all";
    public static final String USER_CREATE_ALL = "user.create.all";
    public static final String USER_UPDATE_ALL = "user.update.all";
    public static final String USER_DISABLE_ALL = "user.disable.all";
    public static final String ROLE_ASSIGN = "role.assign";

    // system(02/06)
    public static final String SYSTEM_CONFIG_MANAGE = "system.config.manage";
    public static final String JUDGE_NODE_MANAGE = "judge.node.manage";
    public static final String AUDIT_READ_ALL = "audit.read.all";
    public static final String BACKUP_MANAGE = "backup.manage";

    // activity / 报名(活动报名管理,独立业务,与比赛参赛解耦)
    public static final String ACTIVITY_LIST_PUBLIC = "activity.list.public";
    /** 管理自己创建的活动(admin;super 经 manage.all 兜底) */
    public static final String ACTIVITY_MANAGE_OWN = "activity.manage.own";
    /** 管理全站活动(仅 super) */
    public static final String ACTIVITY_MANAGE_ALL = "activity.manage.all";

    // practice / 练习（23）
    public static final String PRACTICE_LIST_PUBLIC = "practice.list.public";
    public static final String PRACTICE_ENTER = "practice.enter";
    public static final String PRACTICE_SUBMIT = "practice.submit";
    public static final String PRACTICE_CREATE_OWN = "practice.create.own";
    public static final String PRACTICE_UPDATE_OWN = "practice.update.own";
    public static final String PRACTICE_DELETE_OWN = "practice.delete.own";
    public static final String PRACTICE_MANAGE_ALL = "practice.manage.all";
}
