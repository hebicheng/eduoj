package com.eduoj.common.security;

import java.util.Set;

/**
 * 全局角色(05 §2.1,四种;助教为课程域角色不在此列)。
 * 角色 → 能力码模板;模板可被超管调整(05 FR-U0307),此处为出厂默认值,
 * 运行时以 DB 中的角色模板为准(user 模块加载)。
 */
public enum Role {

    USER, TEACHER, ADMIN, SUPER;

    /** 出厂默认能力模板(数据库初始化 seed 用;运行时裁决读 DB) */
    public static Set<String> defaultCapabilities(Role role) {
        Set<String> common = Set.of(
                Capability.AUTH_LOGIN, Capability.AUTH_LOGOUT,
                Capability.PROFILE_READ_OWN, Capability.PROFILE_UPDATE_OWN,
                Capability.NOTIFICATION_READ, Capability.SEARCH_GLOBAL,
                Capability.PROBLEM_LIST_PUBLIC, Capability.PROBLEM_READ_PUBLIC,
                Capability.PROBLEM_SUBMIT, Capability.PROBLEM_RUN,
                Capability.CONTEST_LIST_PUBLIC, Capability.CONTEST_REGISTER,
                Capability.CONTEST_ENTER, Capability.CONTEST_SUBMIT,
                Capability.CONTEST_STANDING_READ, Capability.CONTEST_VIRTUAL_JOIN,
                Capability.COURSE_READ_JOINED, Capability.HOMEWORK_READ_JOINED,
                Capability.HOMEWORK_SUBMIT, Capability.EXAM_TAKE_JOINED,
                Capability.ACTIVITY_LIST_PUBLIC,
                Capability.PRACTICE_LIST_PUBLIC, Capability.PRACTICE_ENTER, Capability.PRACTICE_SUBMIT);
        return switch (role) {
            case USER -> common;
            case TEACHER -> union(common, Set.of(
                    // 教师域题目入口收敛：教师无通用建题权（PROBLEM_*_OWN），仅教师域题目管理
                    // （PROBLEM_COURSE_CREATE/UPDATE，/teacher/problems）；建题由 resolveOwnerTypeForCreate 按角色判定。
                    Capability.PROBLEM_COURSE_CREATE, Capability.PROBLEM_COURSE_UPDATE,
                    Capability.COURSE_CREATE_OWN, Capability.COURSE_UPDATE_OWN,
                    Capability.COURSE_STUDENT_LIST_OWN, Capability.COURSE_STUDENT_IMPORT_OWN,
                    Capability.COURSE_STUDENT_REMOVE_OWN, Capability.COURSE_ANALYTICS_READ_OWN,
                    Capability.HOMEWORK_CREATE_OWN, Capability.HOMEWORK_UPDATE_OWN,
                    Capability.HOMEWORK_PUBLISH_OWN, Capability.HOMEWORK_GRADE_OWN,
                    Capability.HOMEWORK_EXPORT_OWN, Capability.EXAM_MANAGE_OWN,
                    Capability.PLAGIARISM_RUN_OWN, Capability.PLAGIARISM_RESOLVE_OWN,
                    Capability.USER_LIST_COURSE, Capability.USER_CREATE_COURSE,
                    Capability.USER_RESET_COURSE));
            case ADMIN -> union(common, Set.of(
                    // 注:公共题库管理权(problem.review.public / problem.manage.all)不在默认模板,
                    // 由超管按人授予(01 §3 ▲、05 §2.1)。用户管理权（USER_LIST_ALL 等）仅在 SUPER 模板，
                    // 管理员无用户管理权（与前端 policy.ts 一致）。
                    Capability.PROBLEM_CREATE_OWN, Capability.PROBLEM_UPDATE_OWN,
                    Capability.PROBLEM_DELETE_OWN, Capability.PROBLEM_PUBLISH_OWN,
                    Capability.PROBLEM_TESTCASE_MANAGE_OWN,
                    Capability.CONTEST_CREATE_OWN, Capability.CONTEST_UPDATE_OWN,
                    Capability.CONTEST_DELETE_OWN, Capability.CONTEST_FREEZE_OWN,
                    Capability.CONTEST_EXPORT_OWN,
                    // 活动报名管理:管理员仅管理自己创建的活动(own);全站管理权 manage.all 仅在 SUPER
                    Capability.ACTIVITY_MANAGE_OWN,
                    // 练习管理:管理员仅管理自己的练习(own);全站管理权 manage.all 仅在 SUPER
                    Capability.PRACTICE_CREATE_OWN, Capability.PRACTICE_UPDATE_OWN,
                    Capability.PRACTICE_DELETE_OWN));
            case SUPER -> union(defaultCapabilities(ADMIN), Set.of(
                    Capability.PROBLEM_REVIEW_PUBLIC, Capability.PROBLEM_MANAGE_ALL,
                    Capability.CONTEST_MANAGE_ALL, Capability.COURSE_MANAGE_ALL,
                    Capability.EXAM_MANAGE_ALL,
                    Capability.ACTIVITY_MANAGE_ALL,
                    Capability.PRACTICE_MANAGE_ALL,
                    // 用户管理权仅在超级管理员（USER_LIST_ALL 等），管理员无（与前端 policy.ts 一致）
                    Capability.USER_LIST_ALL, Capability.USER_CREATE_ALL,
                    Capability.USER_UPDATE_ALL, Capability.USER_DISABLE_ALL,
                    Capability.ROLE_ASSIGN,
                    Capability.SYSTEM_CONFIG_MANAGE, Capability.JUDGE_NODE_MANAGE,
                    Capability.AUDIT_READ_ALL, Capability.BACKUP_MANAGE));
        };
    }

    private static Set<String> union(Set<String> a, Set<String> b) {
        java.util.HashSet<String> out = new java.util.HashSet<>(a);
        out.addAll(b);
        return Set.copyOf(out);
    }
}
