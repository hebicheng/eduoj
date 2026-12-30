import java.io.BufferedReader;
import java.io.InputStreamReader;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;

// Run once inside the new container. Both stdin and stdout are private pipes.
public class AdminHash {
    public static void main(String[] args) throws Exception {
        String password = new BufferedReader(new InputStreamReader(System.in)).readLine();
        if (password == null || password.length() < 24) throw new IllegalArgumentException();
        System.out.println(Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(password));
    }
}
