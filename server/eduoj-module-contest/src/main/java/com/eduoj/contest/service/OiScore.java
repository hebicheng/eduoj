package com.eduoj.contest.service;

/** OI 按题折算后取整，成绩与满分使用相同权重。 */
public final class OiScore {
    private OiScore() {}

    public static int weighted(int raw, Integer weight) {
        int percent = weight == null || weight <= 0 ? 100 : weight;
        return (int) Math.round(raw * (percent / 100.0));
    }

    public static int fullScore(Integer score, Integer weight) {
        return weighted(score == null ? 100 : score, weight);
    }
}
