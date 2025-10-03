#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#if defined(_WIN32) || defined(_WIN64)
#include <process.h>
#include <windows.h>
#else
#include <unistd.h>
#include <limits.h>
#if defined(__APPLE__)
#include <mach-o/dyld.h>
#endif
#endif

// Data structure to hold a single reading set (not strictly required but kept for clarity)
typedef struct {
    double temperature; // Celsius
    double moisture;    // Percent
    double ph;          // pH value
    double light;       // 0-100 intensity
} SensorData;

// Forward declarations
static void generate_random_values(double *temperatures, double *moistures, double *phs, double *lights, int count);
static double calculate_average_double(const double *values, int count);
static void evaluate_rules(double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char **pumpStatus, const char **fanStatus, const char **buzzerStatus);
static int log_csv(const char *timestamp, double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char *pumpStatus, const char *fanStatus, const char *buzzerStatus);
static void format_timestamp(char *buf, size_t buflen);
static int parse_double(const char *s, double *out);
static int parse_csv_list_of_doubles(const char *s, double *outValues, int expectedCount, double minAllowed, double maxAllowed, const char *label);
static void print_json(double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char *pumpStatus, const char *fanStatus, const char *buzzerStatus);
static void get_logs_path(char *buf, size_t buflen);

int main(int argc, char **argv) {
    const int COUNT = 10;
    double temperatures[10];
    double moistures[10];
    double phs[10];
    double lights[10];

    // Seed the RNG with time and process id for better variance across rapid calls
    unsigned int seed = (unsigned int)time(NULL);
#if defined(_WIN32) || defined(_WIN64)
    seed ^= (unsigned int)_getpid();
#else
    seed ^= (unsigned int)getpid();
#endif
    srand(seed);

    // Determine mode based on arguments
    // Manual mode expects 4 comma-separated lists: temps, moistures, phs, lights
    // Each list must contain exactly 10 numeric values within specified ranges
    if (argc == 1) {
        // Random mode: generate values for all sensors
        generate_random_values(temperatures, moistures, phs, lights, COUNT);
    } else if (argc == 5) {
        // Manual mode
        // Temperature (20–40)
        if (!parse_csv_list_of_doubles(argv[1], temperatures, COUNT, 20.0, 40.0, "Temperature")) return 1;
        // Soil Moisture (10–60)
        if (!parse_csv_list_of_doubles(argv[2], moistures, COUNT, 10.0, 60.0, "Soil Moisture")) return 1;
        // pH (6–8)
        if (!parse_csv_list_of_doubles(argv[3], phs, COUNT, 6.0, 8.0, "pH")) return 1;
        // Light (0–100)
        if (!parse_csv_list_of_doubles(argv[4], lights, COUNT, 0.0, 100.0, "Light")) return 1;
    } else {
        fprintf(stderr, "Error: Expected either no arguments (random) or 4 comma-separated lists: temps,moists,phs,lights. Received %d argument(s).\n", argc - 1);
        return 1;
    }

    // Values are held in arrays; struct storage not required

    // Calculate averages
    double avgTemp = calculate_average_double(temperatures, COUNT);
    double avgMoist = calculate_average_double(moistures, COUNT);
    double avgPh = calculate_average_double(phs, COUNT);
    double avgLight = calculate_average_double(lights, COUNT);

    // Determine statuses using AND-rule logic
    const char *pumpStatus = "OFF";
    const char *fanStatus = "OFF";
    const char *buzzerStatus = "OFF";
    evaluate_rules(avgTemp, avgMoist, avgPh, avgLight, &pumpStatus, &fanStatus, &buzzerStatus);

    // Format timestamp
    char ts[32];
    format_timestamp(ts, sizeof(ts));

    // Log CSV (best effort)
    if (log_csv(ts, avgTemp, avgMoist, avgPh, avgLight, pumpStatus, fanStatus, buzzerStatus) != 0) {
        fprintf(stderr, "Warning: Failed to write to logs.csv\n");
    }

    // Print JSON to stdout
    print_json(avgTemp, avgMoist, avgPh, avgLight, pumpStatus, fanStatus, buzzerStatus);
    return 0;
}

// Generate random values for all sensors within the required ranges
static void generate_random_values(double *temperatures, double *moistures, double *phs, double *lights, int count) {
    // Temperature: 20–40; Moisture: 10–60; pH: 6–8; Light: 0–100
    for (int i = 0; i < count; i++) {
        // Add fractional parts for variability
        temperatures[i] = 20.0 + (rand() % 2101) / 100.0; // 20.00 .. 41.00 (cap later)
        if (temperatures[i] > 40.0) temperatures[i] = 40.0;
        moistures[i] = 10.0 + (rand() % 5101) / 100.0;    // 10.00 .. 61.00 (cap later)
        if (moistures[i] > 60.0) moistures[i] = 60.0;
        phs[i] = 6.0 + (rand() % 201) / 100.0;            // 6.00 .. 8.01 (cap later)
        if (phs[i] > 8.0) phs[i] = 8.0;
        lights[i] = (rand() % 10001) / 100.0;             // 0.00 .. 100.01 (cap later)
        if (lights[i] > 100.0) lights[i] = 100.0;
    }
}

// Calculate average of a double array, returned as double
static double calculate_average_double(const double *values, int count) {
    if (count <= 0) return 0.0;
    long long sum = 0;
    // Sum in double precision but keep accumulator type wide
    double dsum = 0.0;
    for (int i = 0; i < count; i++) dsum += values[i];
    (void)sum; // suppress unused warning if any toolchain complains
    return dsum / (double)count;
}

// Evaluate rule outputs based on AND logic and thresholds
static void evaluate_rules(double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char **pumpStatus, const char **fanStatus, const char **buzzerStatus) {
    const double soilDryThreshold = 30.0;   // avg moisture < 30 → dry
    const double tempHighThreshold = 35.0;  // avg temp > 35 → high
    const double phLowThreshold = 6.0;      // bad if < 6
    const double phHighThreshold = 7.5;     // bad if > 7.5
    const double lightLowThreshold = 20.0;  // avg light < 20 → low

    int soilDry = (avgMoist < soilDryThreshold);
    int tempHigh = (avgTemp > tempHighThreshold);
    int phBad = (avgPh < phLowThreshold) || (avgPh > phHighThreshold);
    int lowLight = (avgLight < lightLowThreshold);

    *pumpStatus = (soilDry && !tempHigh && !phBad && !lowLight) ? "ON" : "OFF";
    *fanStatus = tempHigh ? "ON" : "OFF";
    *buzzerStatus = (tempHigh || phBad || lowLight || soilDry) ? "ON" : "OFF";
}

// Append a row to logs.csv with header if file is new
static int log_csv(const char *timestamp, double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char *pumpStatus, const char *fanStatus, const char *buzzerStatus) {
    char filename[1024];
    get_logs_path(filename, sizeof(filename));

    // Check if file exists to decide header writing
    int writeHeader = 0;
    FILE *check = fopen(filename, "r");
    if (check == NULL) {
        writeHeader = 1;
    } else {
        fclose(check);
    }

    FILE *f = fopen(filename, "a");
    if (f == NULL) {
        fprintf(stderr, "Error: Unable to open %s for appending.\n", filename);
        return -1;
    }

    if (writeHeader) {
        fprintf(f, "Timestamp,AvgTemp,AvgMoist,AvgPh,AvgLight,PumpStatus,FanStatus,BuzzerStatus\n");
    }
    fprintf(f, "%s,%.2f,%.2f,%.2f,%.2f,%s,%s,%s\n",
        timestamp, avgTemp, avgMoist, avgPh, avgLight, pumpStatus, fanStatus, buzzerStatus);
    fclose(f);
    return 0;
}

// Format timestamp as YYYY-MM-DD HH:MM:SS
static void format_timestamp(char *buf, size_t buflen) {
    time_t t = time(NULL);
    struct tm tmval;
    // MSVC provides localtime_s, POSIX provides localtime_r. MinGW may lack both,
    // so we safely copy from localtime result.
#if defined(_MSC_VER)
    localtime_s(&tmval, &t);
#elif defined(__unix__) || defined(__APPLE__)
    localtime_r(&t, &tmval);
#else
    struct tm *tmp = localtime(&t);
    if (tmp) tmval = *tmp;
#endif
    strftime(buf, buflen, "%Y-%m-%d %H:%M:%S", &tmval);
}

// Resolve a stable path for logs.csv next to the executable
static void get_logs_path(char *buf, size_t buflen) {
#if defined(_WIN32) || defined(_WIN64)
    char exePath[MAX_PATH];
    DWORD len = GetModuleFileNameA(NULL, exePath, MAX_PATH);
    if (len > 0 && len < MAX_PATH) {
        // strip filename
        int i = (int)len - 1;
        while (i >= 0 && exePath[i] != '\\' && exePath[i] != '/') i--;
        if (i >= 0) {
            exePath[i + 1] = '\0';
            snprintf(buf, buflen, "%slogs.csv", exePath);
            return;
        }
    }
    // fallback to current directory
    snprintf(buf, buflen, "logs.csv");
#elif defined(__APPLE__)
    char exePath[PATH_MAX];
    uint32_t size = sizeof(exePath);
    if (_NSGetExecutablePath(exePath, &size) == 0) {
        // canonicalize if possible
        char realbuf[PATH_MAX];
        const char *p = realpath(exePath, realbuf) ? realbuf : exePath;
        int i = (int)strlen(p) - 1;
        while (i >= 0 && p[i] != '/') i--;
        if (i >= 0) {
            snprintf(buf, buflen, "%.*s/logs.csv", i, p);
            return;
        }
    }
    snprintf(buf, buflen, "logs.csv");
#else
    char linkpath[64];
    char exePath[PATH_MAX];
    ssize_t len;
    snprintf(linkpath, sizeof(linkpath), "/proc/%ld/exe", (long)getpid());
    len = readlink(linkpath, exePath, sizeof(exePath) - 1);
    if (len > 0) {
        exePath[len] = '\0';
        int i = (int)len - 1;
        while (i >= 0 && exePath[i] != '/') i--;
        if (i >= 0) {
            snprintf(buf, buflen, "%.*s/logs.csv", i, exePath);
            return;
        }
    }
    snprintf(buf, buflen, "logs.csv");
#endif
}

// Parse double safely from string
static int parse_double(const char *s, double *out) {
    char *end = NULL;
    double v = strtod(s, &end);
    if (s == end || *end != '\0') return 0;
    *out = v;
    return 1;
}

// Parse a comma-separated list of doubles with bounds checking
static int parse_csv_list_of_doubles(const char *s, double *outValues, int expectedCount, double minAllowed, double maxAllowed, const char *label) {
    // Make a local copy to tokenize safely
    char *copy = _strdup(s);
    if (!copy) copy = strdup(s); // for non-MSVC environments
    if (!copy) {
        fprintf(stderr, "Error: memory allocation failed while parsing %s list.\n", label);
        return 0;
    }

    int count = 0;
    char *token;
#if defined(_MSC_VER)
    char *context = NULL;
    token = strtok_s(copy, ",", &context);
    while (token && count < expectedCount) {
        // Trim spaces
        while (*token == ' ' || *token == '\t') token++;
        char *endp = token + strlen(token) - 1;
        while (endp >= token && (*endp == ' ' || *endp == '\t')) { *endp = '\0'; endp--; }
        double v;
        if (!parse_double(token, &v)) {
            fprintf(stderr, "Error: invalid %s value '%s' at position %d.\n", label, token, count + 1);
            free(copy);
            return 0;
        }
        if (v < minAllowed || v > maxAllowed) {
            fprintf(stderr, "Error: %s value %.3f out of allowed range [%.2f, %.2f] at position %d.\n",
                label, v, minAllowed, maxAllowed, count + 1);
            free(copy);
            return 0;
        }
        outValues[count++] = v;
        token = strtok_s(NULL, ",", &context);
    }
#else
    token = strtok(copy, ",");
    while (token && count < expectedCount) {
        while (*token == ' ' || *token == '\t') token++;
        char *endp = token + strlen(token) - 1;
        while (endp >= token && (*endp == ' ' || *endp == '\t')) { *endp = '\0'; endp--; }
        double v;
        if (!parse_double(token, &v)) {
            fprintf(stderr, "Error: invalid %s value '%s' at position %d.\n", label, token, count + 1);
            free(copy);
            return 0;
        }
        if (v < minAllowed || v > maxAllowed) {
            fprintf(stderr, "Error: %s value %.3f out of allowed range [%.2f, %.2f] at position %d.\n",
                label, v, minAllowed, maxAllowed, count + 1);
            free(copy);
            return 0;
        }
        outValues[count++] = v;
        token = strtok(NULL, ",");
    }
#endif

    if (count != expectedCount) {
        fprintf(stderr, "Error: Expected %d %s values, received %d.\n", expectedCount, label, count);
        free(copy);
        return 0;
    }
    free(copy);
    return 1;
}

// Print JSON output to stdout
static void print_json(double avgTemp, double avgMoist, double avgPh, double avgLight,
    const char *pumpStatus, const char *fanStatus, const char *buzzerStatus) {
    printf("{ \"avgTemp\": %.2f, \"avgMoist\": %.2f, \"avgPh\": %.2f, \"avgLight\": %.2f, \"pumpStatus\": \"%s\", \"fanStatus\": \"%s\", \"buzzerStatus\": \"%s\" }\n",
        avgTemp, avgMoist, avgPh, avgLight, pumpStatus, fanStatus, buzzerStatus);
}
