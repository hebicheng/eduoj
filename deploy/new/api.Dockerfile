FROM maven:3.9-eclipse-temurin-21-alpine AS build
WORKDIR /src
COPY server/ ./
RUN mvn -B -ntp -pl eduoj-app -am -DskipTests package && mkdir /app && cd /app && jar xf /src/eduoj-app/target/eduoj-app-*.jar BOOT-INF
COPY deploy/new/AdminHash.java /tmp/
RUN javac -proc:none -cp '/app/BOOT-INF/lib/*' -d /app /tmp/AdminHash.java

FROM eclipse-temurin:21-jre-alpine
RUN apk add --no-cache fontconfig ttf-dejavu
WORKDIR /app
COPY --from=build /app/ ./
ENV CLASSPATH=/app:/app/BOOT-INF/classes:/app/BOOT-INF/lib/*
USER 10001:10001
CMD ["java","-Xmx1536m","-Duser.home=/home/eduoj","com.eduoj.app.EduOjApplication"]
