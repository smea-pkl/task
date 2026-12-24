import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import headCoin from "@/assets/head.png";
import tailCoin from "@/assets/tail.png";
import {
  Box,
  Button,
  Card,
  Field,
  HStack,
  Image,
  Input,
  Spinner,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import Layout from "@/layout/Layout";
import { userClient } from "@/lib/user-client";
import { BetMultiplier } from "@/gen/pkl/users/v1/user_service_pb";
import { toaster } from "@/components/ui/toaster";
import { ConnectError } from "@connectrpc/connect";

type HistoryItem = {
  id: number;
  game: string;
  choice: string;
  amount: number;
  multiplier: number;
  result: string;
  payout: number;
  balanceAfter: number;
  createdAt: string;
};

type LastResult = {
  result: string;
  payout: number;
  balance: number;
};

function errMessage(e: unknown): string {
  return ConnectError.from(e).rawMessage || "Terjadi kesalahan";
}

// multTenths mengembalikan faktor pengali nominal taruhan (dalam 1/10).
function multTenths(m: BetMultiplier): number {
  switch (m) {
    case BetMultiplier.MULTIPLIER_1_5:
      return 1.5;
    case BetMultiplier.MULTIPLIER_3_0:
      return 3;
    case BetMultiplier.MULTIPLIER_2_0:
      return 2;
    default:
      return 2;
  }
}

// Palette neon betting-modern
const NEON_WIN = "#06ffa1";
const NEON_LOSE = "#ff0077";
const NEON_ACCENT = "#00f2fe";

export default function Judol() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<"gambar" | "angka">("gambar");
  const [amount, setAmount] = useState("100");
  const [rounds, setRounds] = useState<number>(1);
  const [balance, setBalance] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [lastResult, setLastResult] = useState<LastResult | null>(null);
  const [coinFace, setCoinFace] = useState<"gambar" | "angka">("gambar");
  const [flipAnim, setFlipAnim] = useState(false);
  const [showDisclaimer, setShowDisclaimer] = useState(true);

  const token =
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token");

  const fetchData = async () => {
    const [bal, h] = await Promise.all([
      userClient.getBalance({}),
      userClient.getHistory({}),
    ]);
    return {
      balance: Number(bal.balance),
      bets: h.bets.map((b) => ({
        id: Number(b.id),
        game: b.game,
        choice: b.choice,
        amount: Number(b.amount),
        multiplier: Number(b.multiplier),
        result: b.result,
        payout: Number(b.payout),
        balanceAfter: Number(b.balanceAfter),
        createdAt: b.createdAt,
      })),
    };
  };

  function flipCoin() {
    setFlipAnim(true);
    let step = 0;
    const timer = setInterval(() => {
      step++;
      setCoinFace((f) => (f === "gambar" ? "angka" : "gambar"));
      if (step >= 12) {
        clearInterval(timer);
        setCoinFace(choice);
        setFlipAnim(false);
        navigator.vibrate?.([80, 40, 80]); // haptic feedback
      }
    }, 70);
  }

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    let cancelled = false;
    setFetching(true);
    fetchData()
      .then((d) => {
        if (cancelled) return;
        setBalance(d.balance);
        setHistory(d.bets);
      })
      .catch((e) => {
        if (cancelled) return;
        toaster.create({
          title: "Gagal memuat data",
          description: errMessage(e),
          type: "error",
        });
      })
      .finally(() => {
        if (!cancelled) setFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [navigate, token]);

  const placeBet = async () => {
    const nominal = Number(amount);
    if (!Number.isFinite(nominal) || nominal < 10) {
      toaster.create({
        title: "Taruhan tidak valid",
        description: "Minimal taruhan 10 poin.",
        type: "error",
      });
      return;
    }

    const prevBalance = balance ?? 0;
    const totalCost = nominal * rounds;

    if (prevBalance < totalCost) {
      toaster.create({
        title: "Saldo tidak cukup",
        description: `Butuh ${totalCost.toLocaleString("id-ID")} poin untuk ${rounds} putaran.`,
        type: "error",
      });
      return;
    }

    setLoading(true);
    setBalance(prevBalance - totalCost);

    try {
      // Kita jalankan beruntun sesuai jumlah rounds
      for (let i = 0; i < rounds; i++) {
        flipCoin();
        // Delay visual antar putaran
        await new Promise((resolve) => setTimeout(resolve, 1000));

        const res = await userClient.placeBet({
          game: "coinflip",
          choice,
          amount: BigInt(nominal),
          multiplier: BetMultiplier.MULTIPLIER_2_0, // Default 2x multiplier
        });

        setBalance(Number(res.balance));
        setCoinFace(
          res.result === "menang"
            ? choice
            : choice === "gambar"
              ? "angka"
              : "gambar",
        );
        setLastResult({
          result: res.result,
          payout: Number(res.payout),
          balance: Number(res.balance),
        });

        // Notifikasi mini tiap putaran jika menang
        if (res.result === "menang") {
          toaster.create({
            title: `Putaran ${i + 1}: Menang!`,
            type: "success",
          });
        }
      }

      fetchData()
        .then((d) => {
          setBalance(d.balance);
          setHistory(d.bets);
          setPage(1);
        })
        .catch(() => {});
    } catch (e) {
      // Re-fetch saldo asli jika terjadi error di tengah jalan
      fetchData().then((d) => setBalance(d.balance));
      toaster.create({
        title: "Terjadi gangguan",
        description: errMessage(e),
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  const isWin = lastResult?.result === "menang";
  const totalPages = Math.max(1, Math.ceil(history.length / pageSize));
  const paginatedHistory = history.slice((page - 1) * pageSize, page * pageSize);

  return (
    <Layout>
      {/* Responsible Gaming Banner */}
      {showDisclaimer && (
        <Box
          bg="rgba(10, 10, 12, 0.95)"
          border="1px solid"
          borderColor="whiteAlpha.200"
          color="whiteAlpha.700"
          p="3"
          textAlign="center"
          fontSize="sm"
          mb="4"
          backdropFilter="blur(8px)"
          borderRadius="md"
        >
          <Text fontWeight="bold" color="whiteAlpha.900" mb="1">
            ⚠️ Koin Virtual — Tidak Ada Uang Asli
          </Text>
          <Text>
            Semua poin di sini adalah koin virtual untuk simulasi. Tidak ada
            deposit, tidak ada penarikan uang asli. Main bijak dan atur batas
            harian Anda.
          </Text>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowDisclaimer(false)}
            mt="2"
          >
            Tutup
          </Button>
        </Box>
      )}

      {/* Saldo Hero */}
      <Box
        bg="linear-gradient(135deg, #0a0a0c 0%, #121218 100%)"
        border="1px solid"
        borderColor="whiteAlpha.200"
        borderRadius="2xl"
        p="6"
        mb="6"
        boxShadow="0 0 40px rgba(0, 242, 254, 0.10), inset 0 0 20px rgba(255,255,255,0.02)"
        position="relative"
        overflow="hidden"
      >
        <Box
          position="absolute"
          top="0"
          right="0"
          w="120px"
          h="120px"
          bg="radial-gradient(circle at top right, rgba(0,242,254,0.15), transparent 60%)"
          pointerEvents="none"
        />
        <VStack gap="4" align="start">
          <HStack align="center" justify="space-between" w="full">
            <VStack align="start" gap="1">
              <Text color="gray.400" fontSize="xs" textTransform="uppercase" letterSpacing="wide">
                Saldo Virtual
              </Text>
              <HStack align="center" gap="2">
                <Text fontSize="2xl" fontWeight="bold" color="white" fontFamily="mono">
                  {balance === null ? "…" : balance.toLocaleString("id-ID")}
                </Text>
                <Text color={NEON_ACCENT} fontSize="xs" fontWeight="bold" css={{ filter: `drop-shadow(0 0 8px ${NEON_ACCENT})` }}>
                  ⚡ COIN
                </Text>
              </HStack>
            </VStack>
            <Box
              w="64px"
              h="64px"
              borderRadius="full"
              border="2px solid"
              borderColor="whiteAlpha.200"
              bg="rgba(0,0,0,0.4)"
              backdropFilter="blur(4px)"
              display="flex"
              alignItems="center"
              justifyContent="center"
              boxShadow={`0 0 20px ${NEON_ACCENT}40`}
            >
              <Image
                src={coinFace === "gambar" ? headCoin : tailCoin}
                alt="Koin"
                w="32px"
                h="32px"
                transition="transform 0.07s linear"
                transform={coinFace === "gambar" ? "rotateX(0deg)" : "rotateX(180deg)"}
                css={{ filter: `drop-shadow(0 0 8px ${NEON_ACCENT})` }}
              />
            </Box>
          </HStack>

          {fetching && (
            <HStack gap="2" align="center" color="gray.400" fontSize="sm">
              <Spinner size="sm" />
              <Text>Membaca data…</Text>
            </HStack>
          )}

          {/* Mini live ticker */}
          <Box overflow="hidden" h="28px" mt="2" borderTop="1px solid" borderColor="whiteAlpha.100" pt="2">
            <Box
              css={{
                display: "inline-block",
                whiteSpace: "nowrap",
                animation: "ticker 12s linear infinite",
                color: NEON_ACCENT,
                fontFamily: "mono",
                fontSize: "sm",
                fontWeight: "bold",
                textShadow: `0 0 8px ${NEON_ACCENT}80`,
                "@keyframes ticker": {
                  "0%": { transform: "translateX(100%)" },
                  "100%": { transform: "translateX(-100%)" },
                },
              }}
            >
              {history
                .slice()
                .reverse()
                .slice(0, 5)
                .map((h) => ` ${h.result === "menang" ? "+" : "-"}${h.payout.toLocaleString("id-ID")} · ${h.choice.toUpperCase()} ${h.multiplier}x   │`)
                .join("")}
            </Box>
          </Box>
        </VStack>
      </Box>

      {/* Flip 3D */}
      <Box mb="6">
        <Box position="relative" w="170px" h="170px" mx="auto" perspective="1000px">
          <Box
            position="absolute"
            inset="0"
            borderRadius="full"
            backfaceVisibility="hidden"
            transformStyle="preserve-3d"
            transform={flipAnim
              ? coinFace === "gambar"
                ? "rotateX(720deg)"
                : "rotateX(900deg)"
              : coinFace === "gambar"
                ? "rotateX(0deg)"
                : "rotateX(180deg)"}
            transition="transform 0.06s linear"
            boxShadow={`0 0 40px ${NEON_ACCENT}30, inset 0 0 30px rgba(255,255,255,0.1)`}
            border="1px solid"
            borderColor="whiteAlpha.200"
          >
            <Box position="absolute" inset="0" borderRadius="full" backfaceVisibility="hidden">
              <Image src={headCoin} alt="Head" w="full" h="full" objectFit="contain" />
            </Box>
            <Box position="absolute" inset="0" borderRadius="full" backfaceVisibility="hidden" transform="rotateX(180deg)">
              <Image src={tailCoin} alt="Tail" w="full" h="full" objectFit="contain" />
            </Box>
          </Box>
        </Box>
        <Text textAlign="center" mt="3" fontSize="sm" color="gray.400" fontFamily="mono">
          {lastResult
            ? isWin ? `Menang +${lastResult.payout.toLocaleString("id-ID")} poin` : `Kalah ${lastResult.payout.toLocaleString("id-ID")} poin`
            : "Siap flip"}
        </Text>
      </Box>

      {/* Bet Panel */}
      <Card.Root
        border="1px solid"
        borderColor="whiteAlpha.200"
        borderRadius="3xl"
        bg="rgba(10, 10, 12, 0.8)"
        backdropFilter="blur(16px)"
        variant="subtle"
      >
        <Card.Header px="6" pt="6" pb="4" borderBottom="1px solid" borderColor="whiteAlpha.100">
          <HStack justify="space-between" align="center" w="full">
            <VStack align="start" gap="1">
              <Text color="gray.400" fontSize="xs" textTransform="uppercase" letterSpacing="tight">
                Buat Taruhan
              </Text>
              <Text fontSize="xl" fontWeight="bold" color="white">
                Coin Flip
              </Text>
            </VStack>
            <Box w="10px" h="10px" borderRadius="full" bg={NEON_ACCENT} boxShadow={`0 0 12px ${NEON_ACCENT}`} />
          </HStack>
        </Card.Header>
        <Card.Body px="6" pb="8">
          <Stack gap="5">
            <VStack align="start" gap="3">
              <Field.Root>
                <Field.Label color="gray.400" fontSize="sm" fontWeight="600" textTransform="uppercase" letterSpacing="tight">
                  Pilihan
                </Field.Label>
              </Field.Root>
              <HStack gap="3" w="full">
                {["gambar", "angka"].map((side) => (
                  <Button
                    key={side}
                    flex="1"
                    onClick={() => {
                      setChoice(side as "gambar" | "angka");
                      setCoinFace(side as "gambar" | "angka");
                    }}
                    variant={choice === side ? "solid" : "outline"}
                    borderColor={choice === side ? NEON_ACCENT : "whiteAlpha.200"}
                    color={choice === side ? "white" : "gray.300"}
                    _hover={{ borderColor: NEON_ACCENT, bg: "rgba(0,242,254,0.1)" }}
                  >
                    {side === "gambar" ? "Head" : "Tail"}
                  </Button>
                ))}
              </HStack>
            </VStack>

            <VStack align="start" gap="3">
              <Field.Root>
                <Field.Label color="gray.400" fontSize="sm" fontWeight="600" textTransform="uppercase" letterSpacing="tight">
                  Jumlah Putaran Beruntun
                </Field.Label>
              </Field.Root>
              <HStack gap="3" w="full">
                {[1, 3, 5, 7, 10].map((v) => (
                  <Button
                    key={v}
                    flex="1"
                    onClick={() => setRounds(v)}
                    variant={rounds === v ? "solid" : "outline"}
                    borderColor={rounds === v ? NEON_ACCENT : "whiteAlpha.200"}
                    color={rounds === v ? "white" : "gray.300"}
                    _hover={{ borderColor: NEON_ACCENT, bg: "rgba(0,242,254,0.1)" }}
                  >
                    {v}x
                  </Button>
                ))}
              </HStack>
            </VStack>

            <VStack align="start" gap="3">
              <Field.Root>
                <Field.Label color="gray.400" fontSize="sm" fontWeight="600" textTransform="uppercase" letterSpacing="tight">
                  Nominal Taruhan
                </Field.Label>
              </Field.Root>
              <Input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                bg="rgba(0,0,0,0.3)"
                borderColor="whiteAlpha.200"
                color="white"
                fontFamily="mono"
                fontSize="lg"
                _focus={{ borderColor: NEON_ACCENT, boxShadow: `0 0 0 1px ${NEON_ACCENT}` }}
              />
              <HStack gap="2" wrap="wrap">
                {[100, 300, 500, 1000].map((v) => (
                  <Button
                    key={v}
                    size="sm"
                    onClick={() => setAmount(String(v))}
                    variant={Number(amount) === v ? "solid" : "outline"}
                    borderColor={Number(amount) === v ? NEON_ACCENT : "whiteAlpha.200"}
                    color={Number(amount) === v ? "white" : "gray.400"}
                  >
                    {v}
                  </Button>
                ))}
              </HStack>
              <Text fontSize="xs" color="gray.500" mt="1">
                Total Biaya:{" "}
                <Text as="span" fontFamily="mono" color={NEON_ACCENT} fontWeight="bold">
                  {(Number(amount) * rounds).toLocaleString("id-ID")}
                </Text>{" "}
                poin untuk {rounds} putaran beruntun.
              </Text>
            </VStack>

            <Button
              w="full"
              h="16"
              loading={loading}
              onClick={placeBet}
              disabled={!token || fetching || balance === null}
              fontSize="lg"
              fontWeight="bold"
              textTransform="uppercase"
              letterSpacing="wide"
              borderRadius="xl"
              bgGradient={isWin === true
                ? `to-br, ${NEON_WIN}, #065f46`
                : isWin === false
                ? `to-br, ${NEON_LOSE}, #6b2138`
                : `to-br, ${NEON_ACCENT}, #0c4a6e`}
              boxShadow={`0 0 30px ${NEON_ACCENT}40`}
            >
              {fetching ? "Menyiapkan…" : "Pasang Taruhan"}
            </Button>
          </Stack>
        </Card.Body>
      </Card.Root>

      {/* Riwayat */}
      <Card.Root
        border="1px solid"
        borderColor="whiteAlpha.200"
        borderRadius="2xl"
        bg="rgba(10, 10, 12, 0.6)"
        backdropFilter="blur(12px)"
        mt="8"
        variant="subtle"
      >
        <Card.Header px="6" py="4" borderBottom="1px solid" borderColor="whiteAlpha.100">
          <HStack justify="space-between" align="center">
            <VStack align="start" gap="1">
              <Text color="gray.400" fontSize="xs" textTransform="uppercase" letterSpacing="tight">
                Riwayat
              </Text>
              <Text fontSize="sm" fontWeight="bold" color="white">
                {history.length} Taruhan
              </Text>
            </VStack>
            <Button size="sm" variant="ghost" onClick={fetchData}>
              Segarkan
            </Button>
          </HStack>
        </Card.Header>
        <Card.Body px="6" pb="6">
          <Stack gap="2">
            {paginatedHistory.map((h) => (
              <HStack
                key={h.id}
                justify="space-between"
                align="center"
                borderBottomWidth="1px"
                borderColor="whiteAlpha.100"
                py="3"
                _hover={{ bg: "rgba(255,255,255,0.02)", borderRadius: "md" }}
              >
                <HStack gap="3" align="center">
                  <Box
                    w="8px"
                    h="8px"
                    borderRadius="full"
                    bg={h.result === "menang" ? NEON_WIN : NEON_LOSE}
                  />
                  <VStack align="start" gap="0.5">
                    <HStack gap="2">
                      <Text fontFamily="mono" fontSize="sm" fontWeight="bold" color="whiteAlpha.900">
                        {h.choice === "gambar" ? "Head" : "Tail"}
                      </Text>
                      <Text fontSize="xs" color="gray.500">
                        {h.multiplier}x
                      </Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      {h.amount.toLocaleString("id-ID")} poin
                    </Text>
                  </VStack>
                </HStack>
                <Text
                  fontFamily="mono"
                  fontSize="sm"
                  fontWeight="bold"
                  color={h.result === "menang" ? NEON_WIN : NEON_LOSE}
                >
                  {h.result === "menang" ? "+" : "-"}
                  {h.payout.toLocaleString("id-ID")}
                </Text>
              </HStack>
            ))}
          </Stack>
          <HStack justify="center" gap="4" mt="4">
            <Button size="sm" variant="outline" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
              Prev
            </Button>
            <Text fontSize="sm" color="gray.400">
              Halaman {page} / {totalPages}
            </Text>
            <Button size="sm" variant="outline" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
              Next
            </Button>
          </HStack>
        </Card.Body>
      </Card.Root>
    </Layout>
  );
}
