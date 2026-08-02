package com.eduoj.user.dto;

import java.time.LocalDate;

public record UserActivityPointView(LocalDate date, int count) {
}
